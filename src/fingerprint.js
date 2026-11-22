import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7/+esm";

// ---------- Config ----------
const DATA_URL = "data/processed/decade_fingerprint.json";
const PANEL = 250;          // svg width/height per decade
const RADIUS = 70;          // outer radius of the radar
const LABEL_OFFSET = 12;    // gap between radar and feature labels
const MIN_DECADE_OVERLAP = 0.5; // share of a decade's years the brush must cover

const container = d3.select("#fingerprint-chart");
const tooltip = d3.select("#fingerprint-tooltip");
const fmtRaw = d3.format(".3~g");
const fmtCount = d3.format(",");

// ---------- State ----------
let features = {};
let featureKeys = [];
let decades = [];
let brushRange = { startYear: null, endYear: null };
const pinned = new Set();

// ---------- Data prep ----------
// decade_fingerprint.json already holds true decade medians and their
// 0–1 normalized values, so this only reshapes the rows for drawing.
function buildDecades(rows) {
    return rows
        .map(d => ({
            start: d.decade,
            label: d.label,
            years: d3.range(d.first_year, d.last_year + 1),
            n: d.n,
            raw: d.median,
            norm: d.normalized
        }))
        .sort((a, b) => a.start - b.start);
}

// ---------- Highlight logic ----------
function inBrush(decade) {
    const { startYear, endYear } = brushRange;
    if (startYear == null || endYear == null) return false;

    const covered = decade.years.filter(y => y >= startYear && y <= endYear).length;
    return covered >= Math.max(1, Math.ceil(decade.years.length * MIN_DECADE_OVERLAP));
}

function isActive(decade) {
    return pinned.has(decade.start) || inBrush(decade);
}

function updateHighlight() {
    const hasSelection = brushRange.startYear != null || pinned.size > 0;

    container.selectAll(".fp-panel")
        .classed("is-active", d => isActive(d))
        .classed("is-dimmed", d => hasSelection && !isActive(d))
        .attr("aria-pressed", d => pinned.has(d.start));

    const active = decades.filter(isActive).map(d => d.label);

    d3.select("#fingerprint-status").text(
        active.length
            ? `Highlighted: ${active.join(", ")}`
            : "Drag on the timeline or click a decade to compare"
    );
}

// ---------- Drawing ----------
function drawPanel(panel, decade) {
    const k = featureKeys.length;
    const angle = i => (i / k) * 2 * Math.PI;
    const rScale = d3.scaleLinear().domain([0, 1]).range([0, RADIUS]);
    const polar = (i, r) => [Math.sin(angle(i)) * r, -Math.cos(angle(i)) * r];

    panel.append("div")
        .attr("class", "fp-title")
        .text(decade.label);

    panel.append("div")
        .attr("class", "fp-meta")
        .html(
            `${fmtCount(decade.n)} tracks` +
            (decade.years.length < 10
                ? ` <span class="low-sample">${decade.years.length} ${decade.years.length === 1 ? "year" : "years"} of data</span>`
                : "")
        );

    const svg = panel.append("svg")
        .attr("viewBox", `${-PANEL / 2} ${-PANEL / 2} ${PANEL} ${PANEL}`)
        .attr("role", "img")
        .attr("aria-label", `${decade.label} feature fingerprint`);

    // Reference rings at 0.25, 0.5, 0.75 and 1
    svg.append("g").attr("class", "fp-rings")
        .selectAll("circle")
        .data([0.25, 0.5, 0.75, 1])
        .join("circle")
        .attr("r", d => rScale(d))
        .classed("fp-ring-outer", d => d === 1);

    // Axes + labels
    const axes = svg.append("g").attr("class", "fp-axes")
        .selectAll("g")
        .data(featureKeys)
        .join("g");

    axes.append("line")
        .attr("x2", (d, i) => polar(i, RADIUS)[0])
        .attr("y2", (d, i) => polar(i, RADIUS)[1]);

    axes.append("text")
        .attr("x", (d, i) => polar(i, RADIUS + LABEL_OFFSET)[0])
        .attr("y", (d, i) => polar(i, RADIUS + LABEL_OFFSET)[1])
        .attr("dy", "0.32em")
        .attr("text-anchor", (d, i) => {
            const x = polar(i, 1)[0];
            return x > 0.2 ? "start" : x < -0.2 ? "end" : "middle";
        })
        .text(d => features[d].label);

    // Fingerprint shape
    const shape = d3.lineRadial()
        .angle((d, i) => angle(i))
        .radius(d => rScale(decade.norm[d]))
        .curve(d3.curveLinearClosed);

    svg.append("path")
        .attr("class", "fp-shape")
        .attr("d", shape(featureKeys));

    // Vertices with tooltips
    svg.append("g").attr("class", "fp-dots")
        .selectAll("circle")
        .data(featureKeys)
        .join("circle")
        .attr("cx", (d, i) => polar(i, rScale(decade.norm[d]))[0])
        .attr("cy", (d, i) => polar(i, rScale(decade.norm[d]))[1])
        .attr("r", 3)
        .on("mouseenter", () => tooltip.style("display", "block"))
        .on("mousemove", (event, key) => {
            const unit = features[key].unit;
            tooltip
                .html(`
                    <strong>${decade.label}</strong><br>
                    ${features[key].label}: ${fmtRaw(decade.raw[key])}${unit && !/^0[–-]1$/.test(unit) ? " " + unit : ""}<br>
                    Normalized: ${d3.format(".2f")(decade.norm[key])}
                `)
                .style("left", `${Math.min(event.clientX + 15, window.innerWidth - 190)}px`)
                .style("top", `${event.clientY + 15}px`);
        })
        .on("mouseleave", () => tooltip.style("display", "none"));
}

function draw() {
    container.selectAll("*").remove();

    container.selectAll(".fp-panel")
        .data(decades, d => d.start)
        .join("div")
        .attr("class", "fp-panel")
        .attr("role", "button")
        .attr("tabindex", 0)
        .on("click", (event, d) => {
            pinned.has(d.start) ? pinned.delete(d.start) : pinned.add(d.start);
            updateHighlight();
        })
        .on("keydown", (event, d) => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                pinned.has(d.start) ? pinned.delete(d.start) : pinned.add(d.start);
                updateHighlight();
            }
        })
        .each(function (d) {
            drawPanel(d3.select(this), d);
        });

    updateHighlight();
}

// ---------- Init ----------
async function init() {
    const data = await d3.json(DATA_URL);

    features = data.features;
    featureKeys = Object.keys(features);
    decades = buildDecades(data.decades);

    draw();

    window.addEventListener("yearrangechange", event => {
        brushRange = event.detail;
        updateHighlight();
    });

    d3.select("#fingerprint-clear").on("click", () => {
        pinned.clear();
        updateHighlight();
    });
}

init();
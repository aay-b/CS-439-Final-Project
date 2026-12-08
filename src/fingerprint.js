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
let mode = "shapes"; // "shapes" (radar small multiples) or "aligned" (one shared axis per feature)

// A decade with fewer than 10 years of data is drawn dashed, like low-sample years elsewhere.
const isPartial = decade => decade.years.length < 10;

// Colors that tell highlighted decades apart in the aligned view (Tableau 10, colorblind-friendlier
// than red/green pairs). Unhighlighted decades stay gray.
const DECADE_COLORS = ["#4e79a7", "#f28e2b", "#59a14f", "#e15759", "#76b7b2", "#edc948", "#b07aa1", "#9c755f"];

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

    if (mode === "aligned") drawAligned();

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
        .classed("is-partial", isPartial(decade))
        .attr("d", shape(featureKeys));

    // Vertices with tooltips
    svg.append("g").attr("class", "fp-dots")
        .selectAll("circle")
        .data(featureKeys)
        .join("circle")
        .attr("cx", (d, i) => polar(i, rScale(decade.norm[d]))[0])
        .attr("cy", (d, i) => polar(i, rScale(decade.norm[d]))[1])
        .attr("r", 3)
        .on("mouseenter mousemove", (event, key) => showTooltip(event, decade, key))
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

// ---------- Aligned view ----------
// The radar shapes are good for spotting a decade's overall "fingerprint", but each feature
// sits on its own spoke, so comparing two decades means comparing shapes. This view puts
// every decade on one shared, aligned axis per feature (position on a common scale, the
// most accurate channel), which makes decade-to-decade comparisons direct.
const aligned = d3.select("#fingerprint-aligned-chart");
const ALIGNED = { width: 1100, rowHeight: 38, margin: { top: 34, right: 30, bottom: 30, left: 160 } };

function showTooltip(event, decade, key) {
    const unit = features[key].unit;
    tooltip
        .style("display", "block")
        .html(`
            <strong>${decade.label}</strong><br>
            ${features[key].label}: ${fmtRaw(decade.raw[key])}${unit && !/^0[–-]1$/.test(unit) ? " " + unit : ""}<br>
            Scaled across decades: ${d3.format(".2f")(decade.norm[key])}
            ${isPartial(decade) ? `<br><span class="low-sample">Only ${decade.years.length} ${decade.years.length === 1 ? "year" : "years"} of data</span>` : ""}
        `)
        .style("left", `${Math.min(event.clientX + 15, window.innerWidth - 230)}px`)
        .style("top", `${event.clientY + 15}px`);
}

function togglePin(decade) {
    pinned.has(decade.start) ? pinned.delete(decade.start) : pinned.add(decade.start);
    updateHighlight();
}

function drawAligned() {
    const { width, rowHeight, margin } = ALIGNED;
    const height = margin.top + featureKeys.length * rowHeight + margin.bottom;
    const plotWidth = width - margin.left - margin.right;

    aligned.selectAll("*").remove();
    aligned.attr("viewBox", `0 0 ${width} ${height}`);

    const x = d3.scaleLinear().domain([0, 1]).range([margin.left, margin.left + plotWidth]);
    const y = d3.scalePoint().domain(featureKeys).range([margin.top, height - margin.bottom]).padding(0.5);

    const active = decades.filter(isActive);
    const color = new Map(active.map((d, i) => [d.start, DECADE_COLORS[i % DECADE_COLORS.length]]));

    // Axis ends say what 0 and 1 mean, since this is not the raw value.
    aligned.append("g")
        .attr("class", "axis")
        .attr("transform", `translate(0, ${height - margin.bottom})`)
        .call(d3.axisBottom(x).ticks(5));
    aligned.append("text").attr("class", "fp-aligned-note")
        .attr("x", margin.left).attr("y", 16)
        .text("← lowest decade");
    aligned.append("text").attr("class", "fp-aligned-note")
        .attr("x", margin.left + plotWidth).attr("y", 16).attr("text-anchor", "end")
        .text("highest decade →");

    const rows = aligned.append("g")
        .selectAll("g")
        .data(featureKeys)
        .join("g")
        .attr("transform", key => `translate(0, ${y(key)})`);

    rows.append("line")
        .attr("class", "fp-aligned-rule")
        .attr("x1", x(0)).attr("x2", x(1));

    rows.append("text")
        .attr("class", "fp-aligned-label")
        .attr("x", margin.left - 14)
        .attr("dy", "0.32em")
        .attr("text-anchor", "end")
        .text(key => features[key].label);

    // Gray decades first, highlighted decades on top.
    const ordered = [...decades].sort((a, b) => isActive(a) - isActive(b));

    rows.selectAll("circle")
        .data(key => ordered.map(decade => ({ key, decade })))
        .join("circle")
        .attr("class", d => `fp-aligned-dot${isActive(d.decade) ? " is-active" : ""}${isPartial(d.decade) ? " is-partial" : ""}`)
        .attr("cx", d => x(d.decade.norm[d.key]))
        .attr("r", d => isActive(d.decade) ? 7 : 4.5)
        .style("--dot-color", d => color.get(d.decade.start) ?? null)
        .on("mouseenter mousemove", (event, d) => showTooltip(event, d.decade, d.key))
        .on("mouseleave", () => tooltip.style("display", "none"))
        .on("click", (event, d) => togglePin(d.decade));

    // Legend: which color is which highlighted decade.
    const legend = d3.select("#fingerprint-aligned").selectAll(".fp-aligned-legend").data([null])
        .join("p").attr("class", "view-legend fp-aligned-legend");
    legend.selectAll("*").remove();
    if (active.length === 0) {
        legend.append("span").text("Gray dots are decades. Drag on the timeline or switch to Shapes and click a decade to highlight it.");
    } else {
        for (const d of active) {
            const item = legend.append("span").attr("class", "legend-item");
            item.append("span").attr("class", "fp-legend-dot").style("background", color.get(d.start));
            item.append("span").text(d.label + (isPartial(d) ? ` (${d.years.length} ${d.years.length === 1 ? "year" : "years"} of data)` : ""));
        }
    }
}

function setMode(next) {
    mode = next;
    d3.select("#fp-mode-shapes").attr("aria-pressed", mode === "shapes");
    d3.select("#fp-mode-aligned").attr("aria-pressed", mode === "aligned");
    container.property("hidden", mode !== "shapes");
    d3.select("#fingerprint-aligned").property("hidden", mode !== "aligned");
    tooltip.style("display", "none");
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

    d3.select("#fp-mode-shapes").on("click", () => setMode("shapes"));
    d3.select("#fp-mode-aligned").on("click", () => setMode("aligned"));

    d3.select("#fingerprint-clear").on("click", () => {
        pinned.clear();
        updateHighlight();
    });
}

init();
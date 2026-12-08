// View 4: "Song explorer" (details on demand)
//
// A scatterplot with one dot per song. The user picks which two features go on the
// x and y axes (energy vs. valence to start). Only songs from the years brushed on
// the timeline are shown. Dots are colored by popularity. Hovering a dot shows the
// song name, artist and year; clicking it opens the song on Spotify.
//
// The data (data/processed/songs_sample.csv) is a sample of about 15,000 songs, so the
// dots are drawn on a <canvas>, which stays fast with thousands of points. The axes
// and the hover ring are drawn in an SVG laid on top of the canvas.

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7/+esm";

const WIDTH = 1100;
const HEIGHT = 480;
const MARGIN = { top: 20, right: 30, bottom: 55, left: 70 };
const DOT_RADIUS = 3.2;
const HIT_RADIUS = 12;   // how close the mouse must be to a dot to "grab" it

const DECIMALS = { "0-1": 3, dB: 1, BPM: 1, minutes: 2 };
const UNIT_SUFFIX = { "0-1": "", dB: " dB", BPM: " BPM", minutes: " min" };

// Song names can contain characters like & or <, so escape them before putting them in HTML.
function escapeHtml(text) {
    return String(text)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

export async function initExplorer() {
    const root = d3.select("#explorer");
    if (root.empty()) return;

    const summary = await d3.json("data/processed/yearly_summary.json");
    const features = summary.features;
    const featureKeys = Object.keys(features);

    // Read the CSV by hand instead of using d3.autoType. The Spotify "id" is a text code
    // and autoType could turn an id that looks like a number into a number, which would
    // break the Spotify link.
    const songs = await d3.csv("data/processed/songs_sample.csv", row => {
        const song = {
            id: row.id,
            name: row.name,
            artists: row.artists,
            year: +row.year,
            popularity: +row.popularity
        };
        for (const key of featureKeys) song[key] = +row[key];
        return song;
    });
    // Sort so the most popular songs are drawn last, i.e. on top of the others.
    songs.sort((a, b) => a.popularity - b.popularity);

    const state = { xFeature: "energy", yFeature: "valence", range: null };

    // --- Page elements ----------------------------------------------------------------
    const xSelect = root.select("#explorer-x");
    const ySelect = root.select("#explorer-y");
    for (const select of [xSelect, ySelect]) {
        select.selectAll("option")
            .data(featureKeys)
            .join("option")
            .attr("value", key => key)
            .text(key => features[key].label);
    }
    xSelect.property("value", state.xFeature);
    ySelect.property("value", state.yFeature);

    const canvas = root.select("#explorer-canvas").node();
    const ctx = canvas.getContext("2d");
    const overlay = root.select("#explorer-overlay");
    const tooltip = root.select("#explorer-tooltip");

    // Make the canvas sharp on high-resolution screens.
    const dpr = window.devicePixelRatio || 1;
    canvas.width = WIDTH * dpr;
    canvas.height = HEIGHT * dpr;
    overlay.attr("viewBox", `0 0 ${WIDTH} ${HEIGHT}`);

    // Popularity color. The dots live on a canvas (not styled by CSS), so the colors are
    // chosen here and re-chosen whenever the page switches between light and dark mode.
    //   light page: pale green (low popularity) -> deep green (high popularity)
    //   dark page:  dim green (low popularity)  -> bright green (high popularity)
    const maxPopularity = d3.max(songs, d => d.popularity);
    let color;

    function updateColors() {
        // The ramp's two ends are CSS variables in explorer.css (--ex-pop-low/high).
        const styles = getComputedStyle(root.node());
        const low = styles.getPropertyValue("--ex-pop-low").trim() || "#c9dbb8";
        const high = styles.getPropertyValue("--ex-pop-high").trim() || "#3e5a2e";
        color = d3.scaleLinear().domain([0, maxPopularity]).range([low, high]).clamp(true);

        // Rebuild the little color bar in the legend.
        const stops = d3.range(0, 1.01, 0.25).map(t => color(t * maxPopularity)).join(", ");
        root.select("#explorer-colorbar").style("background", `linear-gradient(to right, ${stops})`);
    }
    updateColors();
    root.select("#explorer-colorbar-max").text(maxPopularity);

    root.select("#explorer-note").text(
        `Sample of ${d3.format(",")(songs.length)} songs: the 50 most popular plus 100 random songs ` +
        `from each year, so popular songs appear more often here than in all of Spotify.`);

    const plotWidth = WIDTH - MARGIN.left - MARGIN.right;
    const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;

    // Axis range for a feature. Always uses ALL songs, so the axes do not jump around
    // when the brush changes.
    function makeScale(feature, range) {
        let domain;
        if (features[feature].unit === "0-1") {
            domain = [0, 1];
        } else {
            const [lo, hi] = d3.extent(songs, d => d[feature]);
            const pad = (hi - lo) * 0.03;
            domain = [lo - pad, hi + pad];
        }
        return d3.scaleLinear().domain(domain).range(range);
    }

    function axisLabel(feature) {
        const { label, unit } = features[feature];
        return unit === "0-1" ? label : `${label} (${unit})`;
    }

    function formatValue(feature, value) {
        const unit = features[feature].unit;
        return d3.format(`.${DECIMALS[unit] ?? 2}f`)(value) + (UNIT_SUFFIX[unit] ?? "");
    }

    // What the mouse is currently over, and the search structure used to find it.
    let hovered = null;
    let quadtree = null;

    function visibleSongs() {
        if (!state.range) return songs;
        return songs.filter(d => d.year >= state.range.start && d.year <= state.range.end);
    }

    function draw() {
        const x = makeScale(state.xFeature, [MARGIN.left, MARGIN.left + plotWidth]);
        const y = makeScale(state.yFeature, [MARGIN.top + plotHeight, MARGIN.top]);
        const shown = visibleSongs();

        // ---- dots (canvas) ----
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, WIDTH, HEIGHT);
        ctx.globalAlpha = 0.8;
        for (const d of shown) {
            d.px = x(d[state.xFeature]);
            d.py = y(d[state.yFeature]);
            ctx.fillStyle = color(d.popularity);
            ctx.beginPath();
            ctx.arc(d.px, d.py, DOT_RADIUS, 0, 2 * Math.PI);
            ctx.fill();
        }
        ctx.globalAlpha = 1;

        // The quadtree lets the mouse find the nearest dot quickly, even with thousands of dots.
        quadtree = d3.quadtree().x(d => d.px).y(d => d.py).addAll(shown);

        // ---- axes (svg) ----
        overlay.selectAll("*").remove();
        overlay.append("g")
            .attr("class", "axis")
            .attr("transform", `translate(0, ${MARGIN.top + plotHeight})`)
            .call(d3.axisBottom(x).ticks(8));
        overlay.append("g")
            .attr("class", "axis")
            .attr("transform", `translate(${MARGIN.left}, 0)`)
            .call(d3.axisLeft(y).ticks(8));
        overlay.append("text")
            .attr("x", MARGIN.left + plotWidth / 2)
            .attr("y", HEIGHT - 12)
            .attr("text-anchor", "middle")
            .text(axisLabel(state.xFeature));
        overlay.append("text")
            .attr("transform", "rotate(-90)")
            .attr("x", -(MARGIN.top + plotHeight / 2))
            .attr("y", 18)
            .attr("text-anchor", "middle")
            .text(axisLabel(state.yFeature));
        overlay.append("circle")
            .attr("id", "explorer-ring")
            .attr("r", 8)
            .attr("fill", "none")
            .attr("stroke-width", 2)
            .style("display", "none");

        // ---- text above the chart ----
        const span = state.range ? `from ${state.range.start}–${state.range.end}` : "from all years";
        root.select("#explorer-count").text(
            shown.length === 0
                ? "No songs in the selected years."
                : `${d3.format(",")(shown.length)} songs ${span}`);

        hovered = null;
        tooltip.style("display", "none");
    }

    // ---- hover and click on the canvas ----
    function songAt(event) {
        if (!quadtree) return null;
        const rect = canvas.getBoundingClientRect();
        // The canvas is scaled by CSS, so convert from screen pixels to chart pixels.
        const mx = (event.clientX - rect.left) * (WIDTH / rect.width);
        const my = (event.clientY - rect.top) * (HEIGHT / rect.height);
        return quadtree.find(mx, my, HIT_RADIUS) || null;
    }

    d3.select(canvas)
        .on("mousemove", event => {
            const d = songAt(event);
            hovered = d;
            const ring = overlay.select("#explorer-ring");

            if (!d) {
                ring.style("display", "none");
                tooltip.style("display", "none");
                canvas.style.cursor = "default";
                return;
            }

            canvas.style.cursor = "pointer";
            ring.style("display", null).attr("cx", d.px).attr("cy", d.py);

            tooltip.style("display", "block").html(`
                <strong>${escapeHtml(d.name)}</strong><br>
                ${escapeHtml(d.artists)}<br>
                ${d.year} · popularity ${d.popularity}<br>
                ${escapeHtml(features[state.xFeature].label)}: ${formatValue(state.xFeature, d[state.xFeature])}<br>
                ${escapeHtml(features[state.yFeature].label)}: ${formatValue(state.yFeature, d[state.yFeature])}<br>
                <span class="hint">Click to open in Spotify</span>
            `);

            const tipWidth = 260;
            const tipHeight = 160;
            const left = event.clientX + tipWidth + 20 > window.innerWidth
                ? event.clientX - tipWidth - 15
                : event.clientX + 15;
            const top = event.clientY + tipHeight + 20 > window.innerHeight
                ? event.clientY - tipHeight - 15
                : event.clientY + 15;
            tooltip.style("left", `${left}px`).style("top", `${top}px`);
        })
        .on("mouseleave", () => {
            hovered = null;
            overlay.select("#explorer-ring").style("display", "none");
            tooltip.style("display", "none");
            canvas.style.cursor = "default";
        })
        .on("click", event => {
            const d = songAt(event);
            if (d) {
                window.open(`https://open.spotify.com/track/${d.id}`, "_blank", "noopener");
            }
        });

    // ---- listening to the controls and to the timeline ----
    xSelect.on("change", function () { state.xFeature = this.value; draw(); });
    ySelect.on("change", function () { state.yFeature = this.value; draw(); });

    // The timeline sends this event every time the user drags (or clears) a brush.
    window.addEventListener("yearrangechange", event => {
        const { startYear, endYear } = event.detail;
        state.range = startYear == null ? null : { start: startYear, end: endYear };
        draw();
    });

    // Redraw with the right colors when the page switches between light and dark mode.
    new MutationObserver(() => {
        updateColors();
        draw();
    }).observe(document.body, { attributes: true, attributeFilter: ["class"] });

    draw();
}

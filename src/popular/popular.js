// View 3: "Popular vs. everything else"
//
// For the feature picked in the shared dropdown, draw two lines over time:
//   - blue: the median of the top 10% most popular songs of each year
//   - gray: the median of all the other songs that year
// The years brushed on the timeline are shaded in the background, and the
// sentence above the chart says how far apart the two lines are in those years.
//
// All numbers come ready-made from data/processed/yearly_summary.json
// (top10_median and rest_median), so no heavy calculation happens here.

import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7/+esm";

const WIDTH = 1100;
const HEIGHT = 380;
const MARGIN = { top: 20, right: 40, bottom: 50, left: 70 };

// Colors are set in popular.css (so they can change in dark mode), not here.

// How many decimals to show for each kind of unit, and what to print after the number.
const DECIMALS = { "0-1": 3, dB: 1, BPM: 1, minutes: 2 };
const UNIT_SUFFIX = { "0-1": "", dB: " dB", BPM: " BPM", minutes: " min" };

export async function initPopular() {
    const root = d3.select("#popular");
    if (root.empty()) return;

    const data = await d3.json("data/processed/yearly_summary.json");
    const years = data.years;
    const features = data.features;

    // What the view currently shows. "range" is null when no years are brushed.
    const state = { feature: "energy", range: null };

    // Start with whatever the shared dropdown shows (if it is already filled in).
    const select = document.getElementById("feature-select");
    if (select && features[select.value]) state.feature = select.value;

    const svg = root.select("#popular-chart");
    const tooltip = root.select("#popular-tooltip");

    function formatValue(feature, value) {
        const unit = features[feature].unit;
        const decimals = DECIMALS[unit] ?? 2;
        return d3.format(`.${decimals}f`)(value) + (UNIT_SUFFIX[unit] ?? "");
    }

    // The sentence under the title: how much higher/lower are popular songs?
    function updateSummary() {
        const feature = state.feature;
        const label = features[feature].label;
        const inRange = years.filter(d =>
            !state.range || (d.year >= state.range.start && d.year <= state.range.end));
        // Years with very few tracks are noisy, so they are left out of the average.
        const reliable = inRange.filter(d => !d.low_sample);
        const span = state.range ? `${state.range.start}–${state.range.end}` : "All years";

        let text;
        if (reliable.length === 0) {
            text = `${span}: too few tracks in these years to compare reliably.`;
        } else {
            const gap = d3.mean(reliable, d => d.top10_median[feature] - d.rest_median[feature]);
            const unit = features[feature].unit;
            const tiny = Math.abs(gap) < 0.5 * Math.pow(10, -(DECIMALS[unit] ?? 2));
            if (tiny) {
                text = `${span}: the most popular songs look about the same as the rest in ${label}.`;
            } else {
                const direction = gap > 0 ? "higher" : "lower";
                text = `${span}: the top 10% most popular songs average ` +
                    `${formatValue(feature, Math.abs(gap))} ${direction} than all other songs in ${label}` +
                    ` (low-sample years left out).`;
            }
        }
        root.select("#popular-summary").text(text);
    }

    function draw() {
        const feature = state.feature;
        const label = features[feature].label;
        const unit = features[feature].unit;

        svg.selectAll("*").remove();
        svg.attr("viewBox", `0 0 ${WIDTH} ${HEIGHT}`);

        const plotWidth = WIDTH - MARGIN.left - MARGIN.right;
        const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;

        const chart = svg.append("g")
            .attr("transform", `translate(${MARGIN.left}, ${MARGIN.top})`);

        const x = d3.scaleLinear()
            .domain(d3.extent(years, d => d.year))
            .range([0, plotWidth]);

        // The y scale fits the two lines (not 0-1), so small gaps stay visible.
        const allValues = years.flatMap(d => [d.top10_median[feature], d.rest_median[feature]]);
        const [lo, hi] = d3.extent(allValues);
        const pad = (hi - lo) * 0.1 || 0.05;
        const y = d3.scaleLinear()
            .domain([lo - pad, hi + pad])
            .range([plotHeight, 0])
            .nice();

        // Axes
        chart.append("g")
            .attr("class", "axis")
            .attr("transform", `translate(0, ${plotHeight})`)
            .call(d3.axisBottom(x).tickFormat(d3.format("d")).ticks(10));
        chart.append("g")
            .attr("class", "axis")
            .call(d3.axisLeft(y).ticks(6));

        // The y axis is fitted to the two lines rather than the feature's full range,
        // which makes small gaps look bigger. Say so on the chart, and show the full range.
        const fullRange = unit === "0-1" ? "0 to 1" : null;
        chart.append("text")
            .attr("class", "axis-note")
            .attr("x", 0)
            .attr("y", -6)
            .text(`Axis zoomed to fit the two lines (${d3.format(".2~f")(y.domain()[0])} to ` +
                `${d3.format(".2~f")(y.domain()[1])}${fullRange ? `, full range ${fullRange}` : ""}), ` +
                "so gaps look larger than on the timeline");

        // Shade the years brushed on the timeline (drawn first so lines sit on top).
        if (state.range) {
            const left = Math.max(0, x(state.range.start - 0.5));
            const right = Math.min(plotWidth, x(state.range.end + 0.5));
            chart.append("rect")
                .attr("class", "brushed-span")
                .attr("x", left)
                .attr("y", 0)
                .attr("width", Math.max(2, right - left))
                .attr("height", plotHeight);
        }

        // Each line is drawn twice: a faint dashed version through every year, then a
        // solid version that skips the low-sample years. So low-sample stretches show as dashes.
        function addLine(key, cssClass) {
            const make = defined => d3.line()
                .defined(defined)
                .x(d => x(d.year))
                .y(d => y(d[key][feature]));

            chart.append("path")
                .datum(years)
                .attr("class", `${cssClass} faint`)
                .attr("fill", "none")
                .attr("stroke-width", 2)
                .attr("stroke-dasharray", "4,4")
                .attr("opacity", 0.45)
                .attr("d", make(() => true));

            chart.append("path")
                .datum(years)
                .attr("class", cssClass)
                .attr("fill", "none")
                .attr("stroke-width", 2.5)
                .attr("stroke-linejoin", "round")
                .attr("stroke-linecap", "round")
                .attr("d", make(d => !d.low_sample));
        }
        addLine("rest_median", "line-rest");
        addLine("top10_median", "line-popular");

        // Axis labels
        chart.append("text")
            .attr("x", plotWidth / 2)
            .attr("y", plotHeight + 42)
            .attr("text-anchor", "middle")
            .text("Year");
        chart.append("text")
            .attr("transform", "rotate(-90)")
            .attr("x", -plotHeight / 2)
            .attr("y", -52)
            .attr("text-anchor", "middle")
            .text(`Median ${label}${unit === "0-1" ? "" : ` (${unit})`}`);

        // Hover: a vertical guide line, a dot on each line, and a tooltip.
        const focus = chart.append("g").style("display", "none");
        focus.append("line")
            .attr("class", "guide")
            .attr("stroke-dasharray", "4,4")
            .attr("y1", 0)
            .attr("y2", plotHeight);
        const dotPopular = focus.append("circle")
            .attr("class", "dot-popular").attr("r", 5).attr("stroke-width", 2);
        const dotRest = focus.append("circle")
            .attr("class", "dot-rest").attr("r", 5).attr("stroke-width", 2);

        const bisectYear = d3.bisector(d => d.year).center;

        chart.append("rect")
            .attr("width", plotWidth)
            .attr("height", plotHeight)
            .attr("fill", "transparent")
            .style("cursor", "crosshair")
            .on("mouseenter", () => {
                focus.style("display", null);
                tooltip.style("display", "block");
            })
            .on("mousemove", function (event) {
                const [mouseX] = d3.pointer(event, this);
                const d = years[bisectYear(years, x.invert(mouseX))];

                focus.attr("transform", `translate(${x(d.year)}, 0)`);
                dotPopular.attr("cy", y(d.top10_median[feature]));
                dotRest.attr("cy", y(d.rest_median[feature]));

                const gap = d.top10_median[feature] - d.rest_median[feature];
                const sign = gap > 0 ? "+" : gap < 0 ? "−" : "";
                const note = d.low_sample
                    ? '<br><span class="low-sample">Low sample size</span>'
                    : "";

                tooltip.html(`
                    <strong>${d.year}</strong><br>
                    Top 10%: ${formatValue(feature, d.top10_median[feature])}<br>
                    Everything else: ${formatValue(feature, d.rest_median[feature])}<br>
                    Gap: ${sign}${formatValue(feature, Math.abs(gap))}<br>
                    Tracks: ${d3.format(",")(d.n)}${note}
                `);

                const tipWidth = 220;
                const tipHeight = 150;
                const left = event.clientX + tipWidth + 20 > window.innerWidth
                    ? event.clientX - tipWidth - 15
                    : event.clientX + 15;
                const top = event.clientY + tipHeight + 20 > window.innerHeight
                    ? event.clientY - tipHeight - 15
                    : event.clientY + 15;
                tooltip.style("left", `${left}px`).style("top", `${top}px`);
            })
            .on("mouseleave", () => {
                focus.style("display", "none");
                tooltip.style("display", "none");
            });

        root.select("#popular-title").text(`Popular vs. Everything Else: ${label}`);
        updateSummary();
    }

    draw();

    // --- Listening to the rest of the dashboard -------------------------------------

    // The timeline sends this event every time the user drags (or clears) a brush.
    window.addEventListener("yearrangechange", event => {
        const { startYear, endYear } = event.detail;
        state.range = startYear == null ? null : { start: startYear, end: endYear };
        draw();
    });

    // The shared feature dropdown.
    if (select) {
        select.addEventListener("change", () => {
            if (features[select.value]) {
                state.feature = select.value;
                draw();
            }
        });
    }

    // Optional: if someone later makes the dropdown announce its changes with
    // window.dispatchEvent(new CustomEvent("featurechange", { detail: { feature } })),
    // this view follows that too.
    window.addEventListener("featurechange", event => {
        const feature = event.detail && event.detail.feature;
        if (features[feature]) {
            state.feature = feature;
            draw();
        }
    });
}

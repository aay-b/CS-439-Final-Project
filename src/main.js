import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7/+esm";
import { initPopular } from "./popular/popular.js";
import { initExplorer } from "./explorer/explorer.js";
import { getState, setFeature, setRange } from "./state.js";

async function loadData() {
    const data = await d3.json("data/processed/yearly_summary.json");

    const featureSelect = d3.select("#feature-select");

    featureSelect.selectAll("option")
        .data(Object.entries(data.features))
        .join("option")
        .attr("value", d => d[0])
        .text(d => d[1].label);

    featureSelect.property("value", getState().feature);

    drawTimeline(data.years, getState().feature, data.features);

    // A native listener (not d3's .on) so it doesn't replace the listeners the
    // other views add to the same dropdown.
    featureSelect.node().addEventListener("change", function () {
        setFeature(this.value);
        drawTimeline(data.years, this.value, data.features);
    });

    setupSelectionBar(data.features);
}

// The bar at the top of the page that always shows the current feature and years.
function setupSelectionBar(features) {
    const render = ({ feature, range }) => {
        d3.select("#bar-feature").text(features[feature]?.label ?? feature);
        d3.select("#bar-years").text(range ? `${range.startYear}–${range.endYear}` : "All years");
        d3.select("#bar-clear").property("hidden", !range);
    };

    render(getState());
    window.addEventListener("dashboardstatechange", event => render(event.detail));

    d3.select("#bar-clear").on("click", () => {
        document.getElementById("reset-brush").click();
    });
}

// "Median Energy" for 0–1 features, "Median Tempo (BPM)" for ones with a real unit.
function axisTitle({ label, unit }) {
    return unit === "0-1" || unit === "0–1" ? `Median ${label}` : `Median ${label} (${unit})`;
}

function drawTimeline(years, feature, features) {
    const svg = d3.select("#timeline-chart");

    svg.selectAll("*").remove();

    const width = 1100;
    const height = 450;

    const margin = {
        top: 20,
        right: 40,
        bottom: 60,
        left: 70
    };

    const chartWidth = width - margin.left - margin.right;
    const chartHeight = height - margin.top - margin.bottom;
    const plotHeight = 270;

    svg.attr("viewBox", `0 0 ${width} ${height}`);

    const chart = svg.append("g")
        .attr("transform", `translate(${margin.left}, ${margin.top})`);

    svg.append("defs")
        .append("clipPath")
        .attr("id", "timeline-clip")
        .append("rect")
        .attr("width", chartWidth)
        .attr("height", plotHeight + 75);

    const plot = chart.append("g")
        .attr("class", "zoomable-plot")
        .attr("clip-path", "url(#timeline-clip)");

    const zoom = d3.zoom()
        .scaleExtent([1, 10])
        .extent([[0, 0], [chartWidth, plotHeight]])
        .translateExtent([[0, 0], [chartWidth, plotHeight]])
        .on("zoom", function (event) {
            const newXScale = event.transform.rescaleX(originalXScale);
            currentXScale = newXScale;
            xAxisGroup.call(
                d3.axisBottom(newXScale)
                    .tickFormat(d3.format("d"))
                    .ticks(10)
            );
            plot.select(".area-path").attr("d", area.x(d => newXScale(d.year)));
            plot.select(".median-path.faint").attr("d", lineAll.x(d => newXScale(d.year)));
            plot.select(".median-path.reliable").attr("d", lineReliable.x(d => newXScale(d.year)));
            plot.select(".track-bars")
                .attr("transform", `translate(${event.transform.x}, 0) scale(${event.transform.k}, 1)`);
            placeBrush();
        });

    const xScale = d3.scaleLinear()
        .domain(d3.extent(years, d => d.year))
        .range([0, chartWidth]);
    
    const originalXScale = xScale.copy();
    let currentXScale = originalXScale.copy();

    const values = years.flatMap(d => [
        d.q1[feature],
        d.q3[feature],
        d.median[feature]
    ]);

    const unit = features[feature].unit;

    const yDomain = unit === "0–1" || unit === "0-1"
        ? [0, 1]
        : d3.extent(values);

    const yPadding = (yDomain[1] - yDomain[0]) * 0.08;

    const yScale = d3.scaleLinear()
        .domain([
            yDomain[0] - yPadding,
            yDomain[1] + yPadding
        ])
        .range([plotHeight, 0]);

    const xAxis = d3.axisBottom(xScale)
        .tickFormat(d3.format("d"))
        .ticks(10);

    const yAxis = d3.axisLeft(yScale);

    const xAxisGroup = chart.append("g")
        .attr("class", "axis x-axis")
        .attr("transform", `translate(0, ${chartHeight})`)
        .call(xAxis);

    chart.append("g")
        .attr("class", "axis")
        .call(yAxis);

    const area = d3.area()
        .x(d => xScale(d.year))
        .y0(d => yScale(d.q1[feature]))
        .y1(d => yScale(d.q3[feature]));

    plot.append("path")
        .datum(years)
        .attr("class", "area-path")
        .attr("d", area);

    // The median line is drawn twice, the same way as in the Popular view: a faint
    // dashed line through every year, then a solid line that skips low-sample years.
    // So years with fewer than 1,000 tracks show up as dashed, faded stretches.
    const lineAll = d3.line()
        .x(d => xScale(d.year))
        .y(d => yScale(d.median[feature]));

    const lineReliable = d3.line()
        .defined(d => !d.low_sample)
        .x(d => xScale(d.year))
        .y(d => yScale(d.median[feature]));

    plot.append("path")
        .datum(years)
        .attr("class", "median-path faint")
        .attr("d", lineAll);

    plot.append("path")
        .datum(years)
        .attr("class", "median-path reliable")
        .attr("d", lineReliable);
    
    const focus = chart.append("g")
        .attr("class", "timeline-focus")
        .style("display", "none");

    focus.append("line")
        .attr("stroke-dasharray", "4,4")
        .attr("y1", 0)
        .attr("y2", plotHeight);

    focus.append("circle")
        .attr("r", 5)
        .attr("stroke-width", 2);

    const tooltip = d3.select("#timeline-tooltip");

    const bisectYear = d3.bisector(d => d.year).center;

    const overlay = chart.append("rect")
        .attr("width", chartWidth)
        .attr("height", plotHeight)
        .attr("fill", "transparent")
        .style("cursor", "crosshair")
        .on("mouseenter", function () {
            focus.style("display", null);
            tooltip.style("display", "block");
        })
        .on("mousemove", function (event) {
            const [mouseX] = d3.pointer(event, this);

            const index = bisectYear(years, currentXScale.invert(mouseX));
            const d = years[index];

            const x = currentXScale(d.year);
            const y = yScale(d.median[feature]);

            focus.attr("transform", `translate(${x}, 0)`);

            focus.select("line")
                .attr("x1", 0)
                .attr("x2", 0);

            focus.select("circle")
                .attr("cx", 0)
                .attr("cy", y);

            const sampleStatus = d.low_sample
                ? '<span class="low-sample">Low sample size</span>'
                : "Sample size sufficient";

            tooltip.html(`
                <strong>${d.year}</strong><br>
                ${features[feature].label}: ${d.median[feature]}<br>
                Q1: ${d.q1[feature]}<br>
                Q3: ${d.q3[feature]}<br>
                Tracks: ${d3.format(",")(d.n)}<br>
                ${sampleStatus}
            `);

            const tooltipWidth = 210;
            const tooltipHeight = 145;

            const left = event.clientX + tooltipWidth + 20 > window.innerWidth
                ? event.clientX - tooltipWidth - 15
                : event.clientX + 15;

            const top = event.clientY + tooltipHeight + 20 > window.innerHeight
                ? event.clientY - tooltipHeight - 15
                : event.clientY + 15;

            tooltip
                .style("left", `${left}px`)
                .style("top", `${top}px`);
        })
        .on("mouseleave", function () {
            focus.style("display", "none");
            tooltip.style("display", "none");
        })
        .call(zoom);

        d3.select("#reset-zoom")
        .on("click", function () {
            overlay.transition()
                .duration(500)
                .call(zoom.transform, d3.zoomIdentity);
        });

        d3.select("#zoom-in")
            .on("click", function () {
                overlay.transition()
                    .duration(250)
                    .call(zoom.scaleBy, 1.5);
            });

        d3.select("#zoom-out")
            .on("click", function () {
                overlay.transition()
                    .duration(250)
                    .call(zoom.scaleBy, 1 / 1.5);
            });


    const barScale = d3.scaleBand()
        .domain(years.map(d => d.year))
        .range([0, chartWidth])
        .padding(0.2);

    const countScale = d3.scaleLinear()
        .domain([0, d3.max(years, d => d.n)])
        .range([0, 45]);

    const stripTop = plotHeight + 25;
    const stripHeight = 50;

    chart.append("text")
        .attr("class", "strip-label")
        .attr("x", 0)
        .attr("y", stripTop - 8)
        .text("Tracks per year");

    const trackBars = plot.append("g")
        .attr("class", "track-bars");

    trackBars.selectAll(".track-bar")
        .data(years)
        .enter()
        .append("rect")
        .attr("class", "track-bar")
        .attr("x", d => barScale(d.year))
        .attr("y", d => stripTop + stripHeight - countScale(d.n))
        .attr("width", barScale.bandwidth())
        .attr("height", d => countScale(d.n))
        .classed("is-low-sample", d => d.low_sample);
        
    const rangeLabel = chart.append("text")
        .attr("class", "range-label")
        .attr("x", chartWidth)
        .attr("y", stripTop - 8)
        .attr("text-anchor", "end");

    const brush = d3.brushX()
        .extent([
            [0, 0],
            [chartWidth, stripHeight]
        ])
        .on("end", function (event) {
            // Moves made from code (restoring the brush after a redraw or a zoom) have
            // no sourceEvent; only a real drag or click should change the selection.
            if (!event.sourceEvent) return;

            if (!event.selection) {
                setRange(null, null);
                return;
            }

            // Convert with the zoomed scale so the years match what is on screen.
            const [startYear, endYear] = event.selection
                .map(px => Math.round(currentXScale.invert(px)));

            setRange(startYear, endYear);
        });

    const brushGroup = chart.append("g")
        .attr("class", "brush")
        .attr("transform", `translate(0, ${stripTop})`)
        .call(brush);

    // Draw the brush over the selected years using the current (possibly zoomed) scale.
    function placeBrush() {
        const range = getState().range;
        if (!range) {
            brushGroup.call(brush.move, null);
            return;
        }
        const left = Math.max(0, currentXScale(range.startYear));
        const right = Math.min(chartWidth, currentXScale(range.endYear));
        // A single selected year still gets a visible sliver; a range zoomed fully
        // out of view hides the brush but keeps the selection.
        if (right < 0 || left > chartWidth || right < left) {
            brushGroup.call(brush.move, null);
        } else {
            brushGroup.call(brush.move, [left, Math.max(right, Math.min(chartWidth, left + 3))]);
        }
    }

    // Brush position and labels both follow the shared state, so a range set from
    // anywhere (the selection bar, another view) shows up here too.
    function showRange() {
        placeBrush();
        const range = getState().range;
        rangeLabel.text(range ? `${range.startYear}–${range.endYear}` : "Drag to select years");
        d3.select("#selected-range")
            .text(range ? `Selected: ${range.startYear}–${range.endYear}` : "No years selected");
    }

    // Keep the labels in sync with the shared state. Removed again on the next redraw.
    window.removeEventListener("dashboardstatechange", drawTimeline.onState);
    drawTimeline.onState = showRange;
    window.addEventListener("dashboardstatechange", showRange);

    // A feature change redraws the chart, so put the existing selection back.
    showRange();

    d3.select("#reset-brush")
        .on("click", () => setRange(null, null));

    chart.append("text")
        .attr("x", chartWidth / 2)
        .attr("y", chartHeight + 50)
        .attr("text-anchor", "middle")
        .text("Year");

    chart.append("text")
        .attr("transform", "rotate(-90)")
        .attr("x", -plotHeight / 2)
        .attr("y", -50)
        .attr("text-anchor", "middle")
        .text(axisTitle(features[feature]));

    d3.select("#timeline-title")
        .text(`${features[feature].label} Over Time`);
}

const themeToggle = document.querySelector("#theme-toggle");
const themeIcon = document.querySelector("#theme-icon");
const themeLabel = document.querySelector("#theme-label");

function applyTheme(theme) {
    document.body.classList.toggle("dark-mode", theme === "dark");

    themeIcon.textContent = theme === "dark" ? "☀" : "☾";
    themeLabel.textContent = theme === "dark" ? "Light mode" : "Dark mode";

    themeToggle.setAttribute(
        "aria-label",
        theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
    );

    localStorage.setItem("theme", theme);
}

const savedTheme = localStorage.getItem("theme") || "light";

applyTheme(savedTheme);

themeToggle.addEventListener("click", () => {
    const newTheme = document.body.classList.contains("dark-mode")
        ? "light"
        : "dark";

    applyTheme(newTheme);
});

loadData();
initPopular();
initExplorer();

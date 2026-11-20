import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7/+esm";
import { initPopular } from "./popular/popular.js";
import { initExplorer } from "./explorer/explorer.js";

async function loadData() {
    const data = await d3.json("data/processed/yearly_summary.json");

    const featureSelect = d3.select("#feature-select");

    featureSelect.selectAll("option")
        .data(Object.entries(data.features))
        .join("option")
        .attr("value", d => d[0])
        .text(d => d[1].label);

    featureSelect.property("value", "energy");

    drawTimeline(data.years, "energy", data.features);

    featureSelect.on("change", function () {
        drawTimeline(data.years, this.value, data.features);
    });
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
            plot.select(".median-path").attr("d", line.x(d => newXScale(d.year)));
            plot.select(".track-bars")
                .attr("transform", `translate(${event.transform.x}, 0) scale(${event.transform.k}, 1)`);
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
        .attr("fill", "#a8b99a")
        .attr("opacity", 0.42)
        .attr("d", area);

    const line = d3.line()
        .x(d => xScale(d.year))
        .y(d => yScale(d.median[feature]));

    plot.append("path")
        .datum(years)
        .attr("class", "median-path")
        .attr("fill", "none")
        .attr("stroke", "#a7c58e")
        .attr("stroke-width", 2.8)
        .attr("stroke-linejoin", "round")
        .attr("stroke-linecap", "round")
        .attr("d", line);
    
    const focus = chart.append("g")
        .style("display", "none");

    focus.append("line")
        .attr("stroke", "#666")
        .attr("stroke-dasharray", "4,4")
        .attr("y1", 0)
        .attr("y2", plotHeight);

    focus.append("circle")
        .attr("r", 5)
        .attr("fill", "#a7c58e")
        .attr("stroke", "white")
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
        .attr("x", 0)
        .attr("y", stripTop - 8)
        .attr("font-size", 11)
        .attr("fill", "#666")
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
        .attr("fill", "#9ca3af")
        .attr("opacity", d => d.low_sample ? 0.25 : 0.8);
        
    const rangeLabel = chart.append("text")
        .attr("x", chartWidth)
        .attr("y", stripTop - 8)
        .attr("text-anchor", "end")
        .attr("font-size", 11)
        .attr("fill", "#2563eb")
        .text("Drag to select years");

    const brush = d3.brushX()
        .extent([
            [0, 0],
            [chartWidth, stripHeight]
        ])
        .on("end", function (event) {
            if (!event.selection) {
                rangeLabel.text("Drag to select years");

                d3.select("#selected-range")
                    .text("No years selected");

                window.dispatchEvent(new CustomEvent("yearrangechange", {
                    detail: { startYear: null, endYear: null }
                }));

                return;
            }

            const [start, end] = event.selection.map(xScale.invert);

            const startYear = Math.round(start);
            const endYear = Math.round(end);

            rangeLabel.text(`${startYear}–${endYear}`);

            d3.select("#selected-range")
                .text(`Selected: ${startYear}–${endYear}`);

            window.dispatchEvent(new CustomEvent("yearrangechange", {
                detail: { startYear, endYear }
            }));
        });

    const brushGroup = chart.append("g")
        .attr("class", "brush")
        .attr("transform", `translate(0, ${stripTop})`)
        .call(brush);

    d3.select("#reset-brush")
        .on("click", function () {
            brushGroup.call(brush.move, null);
        });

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
        .text(`Median ${features[feature].label}`);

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

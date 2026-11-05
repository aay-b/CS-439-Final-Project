import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7/+esm";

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

    const xScale = d3.scaleLinear()
        .domain(d3.extent(years, d => d.year))
        .range([0, chartWidth]);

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

    chart.append("g")
        .attr("class", "axis")
        .attr("transform", `translate(0, ${chartHeight})`)
        .call(xAxis);

    chart.append("g")
        .attr("class", "axis")
        .call(yAxis);

    const area = d3.area()
        .x(d => xScale(d.year))
        .y0(d => yScale(d.q1[feature]))
        .y1(d => yScale(d.q3[feature]));

    chart.append("path")
        .datum(years)
        .attr("fill", "#93c5fd")
        .attr("opacity", 0.4)
        .attr("d", area);

    const line = d3.line()
        .x(d => xScale(d.year))
        .y(d => yScale(d.median[feature]));

    chart.append("path")
        .datum(years)
        .attr("fill", "none")
        .attr("stroke", "#2563eb")
        .attr("stroke-width", 2.5)
        .attr("d", line);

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

    chart.selectAll(".track-bar")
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

loadData();

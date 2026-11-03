import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7/+esm";

async function loadData() {
    const data = await d3.json("data/processed/yearly_summary.json");

    drawTimeline(data.years);
}

function drawTimeline(years) {
    const svg = d3.select("#timeline-chart");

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

    svg.attr("viewBox", `0 0 ${width} ${height}`);

    const chart = svg.append("g")
        .attr("transform", `translate(${margin.left}, ${margin.top})`);

    const xScale = d3.scaleLinear()
        .domain(d3.extent(years, d => d.year))
        .range([0, chartWidth]);

    const yScale = d3.scaleLinear()
        .domain([0, 1])
        .range([chartHeight, 0]);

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

    const line = d3.line()
        .x(d => xScale(d.year))
        .y(d => yScale(d.median.energy));

    const area = d3.area()
    .x(d => xScale(d.year))
    .y0(d => yScale(d.q1.energy))
    .y1(d => yScale(d.q3.energy));

    chart.append("path")
        .datum(years)
        .attr("fill", "#93c5fd")
        .attr("opacity", 0.4)
        .attr("d", area);

    chart.append("path")
        .datum(years)
        .attr("fill", "none")
        .attr("stroke", "#2563eb")
        .attr("stroke-width", 2.5)
        .attr("d", line);

    chart.append("text")
        .attr("x", chartWidth / 2)
        .attr("y", chartHeight + 50)
        .attr("text-anchor", "middle")
        .text("Year");

    chart.append("text")
        .attr("transform", "rotate(-90)")
        .attr("x", -chartHeight / 2)
        .attr("y", -50)
        .attr("text-anchor", "middle")
        .text("Median Energy");
}

loadData();

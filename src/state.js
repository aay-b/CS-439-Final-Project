// Shared dashboard state: the selected audio feature and the brushed year range.
//
// Every view reads the same two values, so they live here in one place instead of
// each view keeping its own copy. The views already listen to these signals, and this
// module keeps them working:
//   - "change" on #feature-select     (the feature dropdown above the timeline)
//   - "yearrangechange" on window     with detail { startYear, endYear } (null = no years)
//
// It also sends "dashboardstatechange" on window with the full state after any change,
// which the page uses for the selection bar.

const state = {
    feature: "energy",
    range: null // { startYear, endYear } or null when no years are selected
};

export function getState() {
    return { feature: state.feature, range: state.range && { ...state.range } };
}

function announce() {
    window.dispatchEvent(new CustomEvent("dashboardstatechange", { detail: getState() }));
}

// Called when the feature dropdown changes. The dropdown's own "change" event is what
// the views listen to, so this only records the value.
export function setFeature(feature) {
    if (feature === state.feature) return;
    state.feature = feature;
    announce();
}

// Called by the timeline brush (and the reset buttons). Pass nulls to clear.
export function setRange(startYear, endYear) {
    const range = startYear == null || endYear == null
        ? null
        : { startYear: Math.min(startYear, endYear), endYear: Math.max(startYear, endYear) };

    const same = range === state.range ||
        (range && state.range &&
            range.startYear === state.range.startYear &&
            range.endYear === state.range.endYear);
    if (same) return;

    state.range = range;
    window.dispatchEvent(new CustomEvent("yearrangechange", {
        detail: range ?? { startYear: null, endYear: null }
    }));
    announce();
}

# CS-439-Final-Project
Final visualization project for CS 439

## Data

Cleaned data files for every view are in [`data/processed/`](data/processed/).
See [`data/README.md`](data/README.md) for what each file contains, how it was cleaned, and known caveats.

## Running locally

The page loads its data with `fetch`, so it has to be served over HTTP (opening
`index.html` directly as a file will not work). From the repository root:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## How the views are linked

`src/state.js` holds the two values every view shares: the selected audio feature and
the brushed year range. The timeline writes to it; the other views listen for:

- `change` on `#feature-select`: the audio feature dropdown above the timeline
- `yearrangechange` on `window`: `event.detail` is `{ startYear, endYear }`, both `null` when no years are selected

A new view only needs to listen for those two events. Shared colors, fonts and spacing are
CSS variables at the top of `src/style.css` (dark mode redefines them on `body.dark-mode`),
so use those instead of hard-coded colors.

## Hosting (GitHub Pages)

The site is plain static files with relative paths, so GitHub Pages can serve it with no
build step. A repository admin enables it once:

1. **Settings → Pages**
2. **Source:** Deploy from a branch
3. **Branch:** `main`, folder `/ (root)` → **Save**

The site then publishes at `https://aay-b.github.io/CS-439-Final-Project/` and updates on
every push to `main`. The empty `.nojekyll` file tells Pages to serve the files as they are.

"""Clean the Kaggle Spotify 1921-2020 dataset and export the files the dashboard loads.

Usage (from the repo root):
    python preprocessing/clean.py                    # reads data/raw/tracks.csv
    python preprocessing/clean.py --raw-dir ../      # or point at wherever tracks.csv lives

Outputs go to data/processed/. See data/README.md for what each file contains.
"""

import argparse
import ast
import json
from pathlib import Path

import numpy as np
import pandas as pd

YEAR_MIN, YEAR_MAX = 1921, 2020
MAX_SPEECHINESS = 0.66          # Spotify: above 0.66 is "probably made entirely of spoken words"
MIN_DURATION_MIN, MAX_DURATION_MIN = 0.5, 15
LOW_SAMPLE_THRESHOLD = 1000     # years with fewer cleaned tracks are flagged as less reliable
TOP_PCT = 0.90                  # within-year popularity percentile that counts as "top 10%"
SAMPLE_TOP_PER_YEAR = 50        # song explorer: most popular songs kept from each year
SAMPLE_RANDOM_PER_YEAR = 100    # song explorer: plus this many random songs from each year
SEED = 439

# Continuous features shown in the views, with display metadata for the front end.
FEATURES = {
    "danceability":     {"label": "Danceability",     "unit": "0-1"},
    "energy":           {"label": "Energy",           "unit": "0-1"},
    "valence":          {"label": "Valence (mood)",   "unit": "0-1"},
    "acousticness":     {"label": "Acousticness",     "unit": "0-1"},
    "instrumentalness": {"label": "Instrumentalness", "unit": "0-1"},
    "speechiness":      {"label": "Speechiness",      "unit": "0-1"},
    "liveness":         {"label": "Liveness",         "unit": "0-1"},
    "loudness":         {"label": "Loudness",         "unit": "dB"},
    "tempo":            {"label": "Tempo",            "unit": "BPM"},
    "duration_min":     {"label": "Song length",      "unit": "minutes"},
}
FEATURE_COLS = list(FEATURES)

# Matches remaster suffixes such as " - 2011 Remaster", " - Remastered 2007",
# " - Versão remasterizada", and bracketed tags anywhere, e.g. "Tosca (1997 Digital Remaster), Act 2".
REMASTER_SUFFIX_RE = r"\s*-\s*[^-()\[\]]*remaster[^-()\[\]]*$"
REMASTER_BRACKET_RE = r"\s*[(\[][^()\[\]]*remaster[^()\[\]]*[)\]]"


def load_and_clean(tracks_path):
    df = pd.read_csv(tracks_path)
    steps = [("raw rows", len(df))]

    def log(label):
        steps.append((label, len(df)))

    # 1. Dates: every format (YYYY, YYYY-MM, YYYY-MM-DD) starts with the year.
    df["year"] = df["release_date"].astype(str).str[:4].astype(int)
    df["duration_min"] = df["duration_ms"] / 60000

    # 4. Invalid values
    df = df[df["name"].notna()]
    log("drop missing names")
    df = df[df["tempo"] > 0]
    log("drop zero tempo")
    df = df[df["duration_min"].between(MIN_DURATION_MIN, MAX_DURATION_MIN)]
    log(f"keep durations {MIN_DURATION_MIN}-{MAX_DURATION_MIN} min")

    # 3. Non-music tracks
    df = df[df["speechiness"] <= MAX_SPEECHINESS]
    log(f"drop speechiness > {MAX_SPEECHINESS}")

    # 2. Duplicates: same song name (ignoring remaster suffixes and case) by the same artists.
    # Keep the earliest release, but credit it with the highest popularity of any copy,
    # since listeners today usually stream the remaster rather than the original.
    df["name_key"] = (df["name"]
                      .str.replace(REMASTER_BRACKET_RE, "", case=False, regex=True)
                      .str.replace(REMASTER_SUFFIX_RE, "", case=False, regex=True)
                      .str.strip().str.lower())
    group = df.groupby(["name_key", "artists"])["popularity"]
    df["popularity"] = group.transform("max")
    df = (df.sort_values(["year", "release_date"])
            .drop_duplicates(["name_key", "artists"], keep="first"))
    log("deduplicate by name + artists (keep earliest)")

    # Range filter happens after dedupe so a 2021 re-release can't hide the original.
    df = df[df["year"].between(YEAR_MIN, YEAR_MAX)]
    log(f"keep years {YEAR_MIN}-{YEAR_MAX}")

    # Within-year popularity percentile; ties share the average rank.
    df["pop_pct"] = df.groupby("year")["popularity"].rank(pct=True, method="average")
    df["is_top10"] = df["pop_pct"] > TOP_PCT

    return df.drop(columns=["name_key"]).reset_index(drop=True), steps


def rounded(d, digits=4):
    return {k: round(float(v), digits) for k, v in d.items()}


def yearly_summary(df):
    years = []
    for year, g in df.groupby("year"):
        top, rest = g[g["is_top10"]], g[~g["is_top10"]]
        years.append({
            "year": int(year),
            "n": len(g),
            "n_top10": len(top),
            "low_sample": len(g) < LOW_SAMPLE_THRESHOLD,
            "median": rounded(g[FEATURE_COLS].median()),
            "q1": rounded(g[FEATURE_COLS].quantile(0.25)),
            "q3": rounded(g[FEATURE_COLS].quantile(0.75)),
            "top10_median": rounded(top[FEATURE_COLS].median()),
            "rest_median": rounded(rest[FEATURE_COLS].median()),
        })
    return {
        "features": FEATURES,
        "low_sample_threshold": LOW_SAMPLE_THRESHOLD,
        "years": years,
    }


def decade_fingerprint(df):
    df = df.assign(decade=df["year"] // 10 * 10)
    med = df.groupby("decade")[FEATURE_COLS].median()
    # Min-max across decades so each feature spans 0-1 and decades are comparable per feature.
    norm = (med - med.min()) / (med.max() - med.min())
    counts = df.groupby("decade")["year"].agg(["size", "min", "max"])
    decades = []
    for decade in med.index:
        decades.append({
            "decade": int(decade),
            "label": f"{decade}s",
            "n": int(counts.loc[decade, "size"]),
            "first_year": int(counts.loc[decade, "min"]),
            "last_year": int(counts.loc[decade, "max"]),
            "median": rounded(med.loc[decade]),
            "normalized": rounded(norm.loc[decade], 3),
        })
    return {"features": FEATURES, "decades": decades}


def parse_artists(s):
    try:
        return ", ".join(ast.literal_eval(s))
    except (ValueError, SyntaxError):
        return s.strip("[]'\"")


def song_sample(df):
    rng = np.random.default_rng(SEED)
    picks = []
    for _, g in df.groupby("year"):
        top = g.nlargest(SAMPLE_TOP_PER_YEAR, "popularity")
        others = g.drop(top.index)
        k = min(SAMPLE_RANDOM_PER_YEAR, len(others))
        picks.append(top)
        picks.append(others.iloc[rng.choice(len(others), size=k, replace=False)])
    s = pd.concat(picks).sort_values(["year", "popularity"], ascending=[True, False])
    out = pd.DataFrame({
        "id": s["id"],
        "name": s["name"],
        "artists": s["artists"].map(parse_artists),
        "year": s["year"],
        "popularity": s["popularity"],
        "pop_pct": s["pop_pct"].round(3),
        "is_top10": s["is_top10"].astype(int),
        "explicit": s["explicit"],
    })
    for col in FEATURE_COLS:
        out[col] = s[col].round(3)
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    repo = Path(__file__).resolve().parent.parent
    parser.add_argument("--raw-dir", type=Path, default=repo / "data" / "raw")
    parser.add_argument("--out-dir", type=Path, default=repo / "data" / "processed")
    args = parser.parse_args()
    args.out_dir.mkdir(parents=True, exist_ok=True)

    df, steps = load_and_clean(args.raw_dir / "tracks.csv")

    def write_json(name, obj):
        with open(args.out_dir / name, "w") as f:
            json.dump(obj, f, separators=(",", ":"))

    write_json("yearly_summary.json", yearly_summary(df))
    write_json("decade_fingerprint.json", decade_fingerprint(df))
    sample = song_sample(df)
    sample.to_csv(args.out_dir / "songs_sample.csv", index=False)

    report = {
        "steps": [{"step": label, "rows_after": n} for label, n in steps],
        "clean_tracks": len(df),
        "years": [int(df["year"].min()), int(df["year"].max())],
        "low_sample_years": sorted(int(y) for y, n in df["year"].value_counts().items()
                                   if n < LOW_SAMPLE_THRESHOLD),
        "songs_sample_rows": len(sample),
    }
    with open(args.out_dir / "cleaning_report.json", "w") as f:
        json.dump(report, f, indent=2)

    prev = None
    for label, n in steps:
        delta = "" if prev is None else f"  (-{prev - n:,})"
        print(f"{label:<45}{n:>9,}{delta}")
        prev = n
    print(f"\nLow-sample years: {report['low_sample_years']}")
    print(f"Song sample rows: {len(sample):,}")
    for p in sorted(args.out_dir.iterdir()):
        print(f"  {p.name:<28}{p.stat().st_size / 1024:>8.0f} KB")


if __name__ == "__main__":
    main()

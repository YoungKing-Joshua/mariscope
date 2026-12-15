# MARISCOPE

**Marine + Scope.** A Ghana-focused maritime observation dashboard: one map, several lenses.
Educational, non-commercial portfolio project. Built by Jai (BSc Marine Science, software engineer).

![Desktop](docs/screenshots/desktop.png)

## What it shows
- **Fishing effort** (apparent fishing hours by area, date and gear) and **vessels** seen in fishing events, with hover card, vessel panel and a near-shore list.
- **Watch flags**: AIS gaps, extended loitering, vessel encounters, fishing effort near the EEZ edge, effort inside the published MPA extent, port activity.
  These are *indicators to review, never accusations.*
- **Fish habitat indicators**: sea-surface temperature and chlorophyll (NOAA), drawn only over open water inside the EEZ, with a comparison of where fishing effort sits. They are habitat conditions, **not fish locations**.
- **Radar detections to review**: GFW SAR detections with no AIS match.
- **Reports**: period vs previous period, downloadable CSV and PDF with sources and limits.

| Mobile | Habitat, flags and reports |
|---|---|
| ![Mobile](docs/screenshots/mobile.png) | ![Panels](docs/screenshots/habitat.png) |

## Limits (also shown in the app)
Not an enforcement system. "Apparent fishing" is an algorithm estimate. AIS misses most canoes and small boats.
Data lags about 72 hours: recent activity, not live tracking. Vessel dots are last fishing-event positions.
The MPA is shown only as its published bounding extent; no official GIS polygon was found, so none is drawn.
"Vessels moving together" is not built: it needs vessel tracks, which the public GFW token cannot read.

## Setup
Requirements: Python 3.11+, Node 20+.

1. Create `.env` in the repo root (it is git-ignored, never commit it):
   ```
   GFW_API_TOKEN=your_global_fishing_watch_token
   ```
   Get a free token at https://globalfishingwatch.org/our-apis/ . `AISSTREAM_API_KEY` is optional and not used yet.
2. API:
   ```
   cd apps/api
   python -m venv .venv
   .venv/Scripts/python -m pip install -r requirements.txt     # Linux/macOS: .venv/bin/python
   .venv/Scripts/python -m uvicorn main:app --port 8000
   ```
3. Web (second terminal):
   ```
   cd apps/web
   npm install
   npm run dev          # http://localhost:5173, proxies /api to port 8000
   ```
The API precomputes the 30, 90 and 180 day ranges (ending at the last day GFW covers) in the background when it starts, so those load fast ("Quick" buttons).
A custom date range is computed on first use and can take up to a minute for the slowest panels; each panel loads on its own and shows its progress or a retry button.
Results are cached on disk in `apps/api/.cache` (git-ignored; delete it to force a refresh).

Tests: `cd apps/api && .venv/Scripts/python -m pip install -r requirements-dev.txt && .venv/Scripts/python -m pytest -q`

## Run without a server (static snapshot)
```
cd apps/api && .venv/Scripts/python export_static.py          # optional: START END (YYYY-MM-DD)
cd ../web && VITE_STATIC=1 npm run build                      # set VITE_BASE=/subpath/ if hosted under a path
npx vite preview
```
This saves the API results to `apps/web/public/data/static/` (git-ignored) and builds a site that reads them, with a fixed period and no token in the browser. Nothing is deployed by this repo.

## Layout
- `apps/api`: FastAPI proxy and cache (`gfw.py` client, `flags.py`, `habitat.py`, `reports.py`, `export_static.py`). The token stays server-side.
- `apps/web`: React, TypeScript, Tailwind, MapLibre GL, Recharts.
- `docs/DATA_NOTES.md`: what each data source really returns. `REPORT.md`: decisions, what works, what failed.

## Data credits
- **Powered by [Global Fishing Watch](https://globalfishingwatch.org).** Fishing effort, events (fishing, loitering, gaps, encounters, port visits), vessel identity and SAR detections. GFW data is for non-commercial use with attribution.
- EEZ boundary: [Marine Regions](https://www.marineregions.org) (VLIZ), CC-BY.
- Sea-surface temperature: NASA JPL MUR SST, and chlorophyll-a: NOAA NESDIS VIIRS, both via [NOAA CoastWatch ERDDAP](https://coastwatch.pfeg.noaa.gov/erddap/).
- MPA extent: Greater Cape Three Points MPA management framework (declared 14 April 2026).
- Basemap: [OpenFreeMap](https://openfreemap.org) / OpenMapTiles / OpenStreetMap contributors.

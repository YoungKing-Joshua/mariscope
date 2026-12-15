# REPORT (session 2)

## Decisions
- Vessel path stays **GFW events** (no AISStream key, no tracks). Positions are last fishing-event positions, labelled as such.
- Habitat from **NOAA CoastWatch ERDDAP** (no login). Copernicus Marine not used: no credentials in .env.
- MPA: only the published extent (bounding box), labelled approximate. No polygon invented.
- Radar: GFW SAR presence (works with the token). Unmatched = "to review".
- No PostGIS: data volumes are small (about 4k effort cells, a few hundred events).
- Static export reads the API functions directly and writes JSON; a `VITE_STATIC=1` build reads those files. Nothing deployed.

## Fixed / verified this session
- Map was blank (maplibre CSS overrode Tailwind `absolute`, plus worker failures). Fixed for dev and production builds.
- Screenshots (headless Chrome): docs/screenshots/desktop.png, mobile.png, habitat.png, panels.png. Mobile layout checked: map on top, panels below.
- "Zero encounters": wrong for longer windows (22 in two years, 10 records in the last 90 days). "Mid-October end": my 1,000-event cap. Both fixed and documented in docs/DATA_NOTES.md.
- Gear filter now applies to vessel dots (gear from GFW vessel identity). Port names cleaned; offshore anchorages no longer drawn as ports.
- Data freshness now comes from GFW's own dataset end date (2026-12-11).

## What works
- Phase 1-2: map, EEZ, ports, effort, date and gear filters, tiles, chart, hover card, vessel panel, near-shore list.
- Phase 3: watch flags (gaps, loitering, encounters, EEZ edge, MPA extent, port activity) with map layer and list.
- Phase 4: SST and chlorophyll layers plus effort-vs-area comparison chart.
- Phase 5: radar detections (881 unmatched / 1,548 matched in the default window).
- Phase 6: period comparison, CSV and PDF download, static export, README.

## What failed / skipped
- AISStream: no key, skipped (step 1). Live positions not added.
- Vessel tracks: not accessible, so "moving together" is not built.
- Official MPA polygon: not found.
- Chlorophyll lags by weeks (ends ~2026-11-12), so the chlorophyll window is clipped to that.
- Habitat and summary calls are slow when cold (up to ~2 min); the NOAA server can 502 (the UI says so; reload retries). Habitat is cached on disk.
- Habitat cells also draw over lakes and coast. EEZ-edge distance ignores coastline by a segment-length heuristic (>8 km segments).
- Sentinel own processing: skipped as requested. No automated tests were written; checks were by API calls and screenshots.
- docs/design/overview.png still does not exist, so the design is my own navy/blue/teal take.
- Not in this repo: Vessels "moving together", Copernicus layers, deployment.

## Next steps
1. Add docs/design/overview.png so the design can be matched.
2. Get an AISStream key and run the 10-15 minute Ghana coverage test.
3. Ask Ghana's Fisheries Commission for the MPA coordinate schedule, then draw the true boundary.
4. Add tests, and pre-warm the cache (or run export_static.py on a schedule).

## Logins you must do
- None required. Optional: AISSTREAM_API_KEY (aisstream.io) for live AIS; Copernicus Marine account for currents.
- To run: see README.md.

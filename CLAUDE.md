# MARISCOPE

Marine + Scope. A Ghana-focused maritime observation dashboard.
Educational, non-commercial portfolio project.
Owner: Jai. BSc Marine Science, software engineer.

## Purpose

One map, three lenses, plus a small watch panel.
Easy to read at a glance for researchers and the public.

- Vessels: where vessels are (as far as data allows),
  type, flag, distance to shore. Hover for a short card.
- Fishing: apparent fishing effort by area, date and gear.
- Fish habitat: sea-surface temperature and chlorophyll
  as habitat indicators. NOT fish locations. Later phase.
- Watch flags: AIS gaps, loitering, encounters, vessels
  moving together (possible pair behaviour), fishing near
  the MPA or EEZ edge, radar detections with no AIS match.
  These are indicators to investigate, never accusations.

## Constraints

- Real data only. Anything simulated is labelled
  SIMULATED in the UI and in the code.
- Free, non-commercial sources only.
- Credit: show "Powered by Global Fishing Watch." linked
  to https://globalfishingwatch.org where its data is used.
- Secrets live in .env, used server-side only.
  Never in the frontend, never committed, never printed.
  Make sure .env is in .gitignore before the first commit.
- Always show data freshness. GFW data lags ~72 hours,
  so this is recent activity, not live tracking.
- State limits in the UI: not an enforcement system,
  "apparent fishing" is an algorithm estimate, and AIS
  misses most canoes and small boats.
- Keep it simple. No dependency without a reason.
  A working app beats a clever architecture.
  Add PostGIS only when the data needs it, and say why.
- Design: clean, modern, navy / blue / teal, glanceable,
  responsive, accessible. Follow docs/design/overview.png.
- Git: small commits, clear messages. Do not add Claude
  as author or co-author on commits or pull requests.

## Default stack (deviate with a reason)

- Web: React, TypeScript, Tailwind, MapLibre GL,
  one charting library.
- API: Python, FastAPI, pandas, geopandas.
- Later: xarray, rasterio, PostGIS if needed.

## Data sources and what we know

Global Fishing Watch (GFW) API
- Token in .env as GFW_API_TOKEN (Bearer auth).
- Gateway: https://gateway.api.globalfishingwatch.org/v3
- Ghana EEZ region id was 8400 in the public-eez-areas
  dataset. Verify it.
- Useful: 4Wings fishing effort, Vessels search,
  Events (fishing, encounter, loitering, port visit, gaps),
  radar-based vessel detections.
- Docs: https://globalfishingwatch.org/our-apis/documentation
- Known caveat: effort data has no individual vessel
  tracks, and the tracks endpoint may reject public
  tokens. Test this, do not assume.

AISStream (free live AIS websocket)
- Key in .env as AISSTREAM_API_KEY (may be missing).
- wss://stream.aisstream.io/v0/stream with a bounding box.
- Terrestrial receivers only, so coverage off Ghana is
  unknown. Test it.

Later phases
- Copernicus Marine (sea temperature, currents)
- NASA Ocean Color (chlorophyll)
- Copernicus Data Space (Sentinel-1 / Sentinel-2)
- Ghana's Greater Cape Three Points MPA was declared
  14 April 2026. Find an official boundary source.
  Do not invent a polygon.

## Phases

0. Data test: what GFW and AISStream really return.
1. Foundation: map, EEZ, ports, fishing effort, filters.
2. Vessels: hover card, vessel panel, near-shore list.
3. Watch flags.
4. Fish habitat layers.
5. Satellite case studies (radar detections vs AIS).
6. Reports and polish.

## How to work

- Use sensible defaults. Do not stop to ask unless a
  login or credential is missing.
- If something is blocked, skip it, note it, continue.
- Record verified API findings in docs/DATA_NOTES.md.
- End each session with REPORT.md: decisions, what works,
  what failed, next steps, and any login I must do.

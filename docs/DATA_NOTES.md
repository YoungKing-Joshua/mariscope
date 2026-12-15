# Data notes (verified 2026-12-15)

## Global Fishing Watch (token from .env, Bearer auth)
- Ghana EEZ: `public-eez-areas` region id **8400** (verified: label "Ghanaian Exclusive Economic Zone", ISO GHA, via `GET /v3/datasets/public-eez-areas/context-layers`).
- 4Wings fishing effort: `POST /v3/4wings/report` with `{"region":{"dataset":"public-eez-areas","id":8400}}`,
  dataset `public-global-fishing-effort:latest` (v5.0). Works with a public token. `format=JSON`, `spatial-resolution=HIGH`,
  `temporal-resolution=ENTIRE`, `group-by=GEARTYPE` returns cells `{lat, lon, geartype, hours, vesselIDs}` on a 0.01 deg grid
  (~4.3k cells for Jun-Aug 2026). `spatial-aggregation=true` + MONTHLY gives monthly totals per gear.
- Events: `POST /v3/events` (HTTP **201** on success) with `datasets`, `startDate`, `endDate`, `regions`. Works for
  fishing, loitering, gaps, port visits. Jun-Aug 2026 in Ghana EEZ: fishing 1291, loitering 2561, gaps 82, port visits 1810,
  **encounters 0**. Max 200 per page, paginate with `offset`.
  Fishing events carry vessel `{id,name,ssvid,flag,type}`, `position`, and `distances.startDistanceFromShoreKm`.
- Vessel search: `GET /v3/vessels/search` (query >= 3 chars) and `GET /v3/vessels/{id}?dataset=public-global-vessel-identity:latest` work.
- Tracks: `public-global-fishing-tracks:latest` -> 404, `public-global-all-tracks:latest` -> **403 forbidden** for this token.
  No vessel tracks available.
- Data lags about 72 h; this is recent activity, not live tracking.

## AISStream
- `AISSTREAM_API_KEY` is not in .env. Test **skipped**. Coverage off Ghana unknown.

## EEZ polygon
- Marine Regions WFS (VLIZ), layer `MarineRegions:eez`, `mrgid=8400`, saved as `apps/web/public/data/ghana_eez.geojson`.
  Credit: Marine Regions (CC-BY).

## Decision: vessel data path
GFW **events** (fishing events with vessel identity + position + distance to shore). No live AIS and no tracks, so vessels
are shown as "last known fishing-event position in the selected window", never as live positions.

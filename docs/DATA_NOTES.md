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

# Updates (session 2, 2026-12-15)

## Corrections to session 1
- **"Events end in mid-October" was my bug**, not a data gap. Events arrive oldest-first and I capped at 1,000. With full paging
  (`gfw.events`) fishing events reach 2026-12-11 (2,455 for 2026-10-01..12-11). All GFW event/effort datasets report `endDate` 2026-12-11.
  `/api/meta` now returns that `data_end` as the real freshness.
- **Encounters are not zero.** The right dataset id is `public-global-encounters-events:latest` (`...encounter-events...` is 404).
  Ghana EEZ: 0 in Jun-Aug 2026, but **22 in two years** (2024-12..2026-12) and 10 records (5 meetings, each listed once per vessel)
  in 2026-09-12..12-11. Vessel-type filters (`vesselTypes`, `encounterTypes`) did not change the count. Rare, not missing.
- Events overlap the window, so old ones appear (loitering from 2018, gaps lasting 16 months, FPSO platforms, `gear` buoys).
  Flags clip to the window and exclude non-moving types and static platforms.
- `POST /events` returns HTTP 201, not 200.
- Vessel gear: `GET /v3/vessels?ids[i]=...&datasets[0]=public-global-vessel-identity:latest` (batch of 40) gives `geartypes`.
  Ids in events match `combinedSourcesInfo[].vesselId` or `selfReportedInfo[].id`.

## Ports
Port-visit anchorage names include "GHANA" and oil fields ("JUBILEE FIELD", "TEN FIELD"). Those are classified `offshore`
(not drawn as ports). Real ports: Tema, Sekondi-Takoradi, Lome (Togo).

## MPA (Greater Cape Three Points)
- No GIS boundary found. The JNCC-hosted management framework gives only an extent: 4°38'19.15"-4°51'24.07" N, 1°47'49.25"-2°18'48.35" W,
  extending 6 nm into the Inshore Exclusion Zone, and says the legal boundary is an approved schedule of survey coordinates (Ghana National Grid).
  Source PDF: https://data.jncc.gov.uk/data/233a2802-61e8-4514-ad24-3cc998cbefc4/ocpp-ghana-greater-cape-three-points-mpa-management-framework.pdf
- The app draws only that bounding box, labelled approximate. The 2021 EBSA proposal has different, broader coordinates; not used.
- Ask Ghana's Fisheries Commission / Ministry for the gazetted coordinate schedule.

## NOAA ERDDAP (no login) https://coastwatch.pfeg.noaa.gov/erddap/griddap
- SST: `jplMURSST41` daily 0.01 deg, to 2026-12-13. Subset with stride 10 (0.1 deg).
- Chlorophyll: `nesdisVHNchlaWeekly` (VIIRS NRT, weekly), ends ~2026-11-12 (lag of weeks). The older `erdMH1chla8day` ends 2022. Redirects (302) need `follow_redirects`.
  Clouds leave NaN gaps. Queries are slow (tens of seconds to minutes) and the server sometimes returns 502, so the API retries and caches to disk.
- SST/chlorophyll cells also cover lakes and the coast; they are indicators only.

## SAR detections
`public-global-sar-presence:latest` via 4Wings works with this token (to 2026-12-13). `group-by=FLAG`, filter `matched='false'` / `'true'`.
2026-09-12..12-11: 881 unmatched, 1,548 matched. Some unmatched sit at offshore oil/gas sites (platforms/FPSOs).

## Still unavailable
Vessel tracks (403/404), so "moving together" is not built. AISStream key still missing.

# Updates (session 3, 2026-12-15)
- **AISStream**: key still not in .env, so the 10-15 minute Ghana coverage test was not run. No live positions and no "moving together" flag
  (that would need real tracks; GFW tracks return 403/404 for this token).
- **Open-water mask**: the Marine Regions EEZ polygon ends at the coastline and excludes lakes and rivers, so a habitat piece (0.05 deg) is kept only
  if its centre is inside the EEZ (`habitat.inside_eez`). Habitat is therefore not drawn outside the EEZ. Comparison statistics still use the coarse 0.2 deg cells.
- **Speed**: ERDDAP habitat pulls take ~15-60 s, GFW events for 180 days ~20-60 s. Results persist in `apps/api/.cache` and the 30/90/180 day presets are
  precomputed at API start. Timed on the default range after warm-up: every endpoint under 2 s (habitat 0.3 s).
- GFW and NOAA calls retry up to 3 times with back-off; NOAA sometimes returns 502 for a few minutes.

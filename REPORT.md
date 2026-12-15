# REPORT (session 1)

## Decisions
- Vessel data path: **GFW fishing events** (identity, flag, type, last event position, distance to shore). No live AIS, no tracks. See docs/DATA_NOTES.md.
- API: FastAPI + httpx, 1-hour in-memory cache, token server-side only. Web: Vite + React + TS + Tailwind 4 + MapLibre + Recharts.
- Basemap: OpenFreeMap positron (free, no key). EEZ polygon: Marine Regions WFS (mrgid 8400).
- Fishing effort is drawn as 0.01 deg cell points coloured by hours (no PostGIS needed at this size).

## What works (verified by API/proxy calls and a successful build)
- GFW: effort (4Wings), events (fishing, loitering, gaps, port visits), vessel lookup, Ghana EEZ id 8400.
- API endpoints: /api/meta, /api/effort, /api/effort/monthly, /api/vessels, /api/ports.
- Web: map, EEZ, ports, effort layer, date + gear filters, summary tiles, monthly gear chart, vessel hover card + panel, near-shore list, credit and limits footer.

## What failed / skipped
- Vessel tracks: 404 (fishing-tracks) and 403 (all-tracks) for this token.
- Encounters: 0 returned for Ghana EEZ Jun-Aug 2026.
- AISStream test skipped: AISSTREAM_API_KEY not in .env.
- docs/design/overview.png does not exist, so the design is my own navy/blue/teal interpretation.
- **Not visually checked in a browser** (no screenshot taken). Please open http://localhost:5173 and look.
- Gear filter affects effort layer, tiles and chart, not vessel dots (events carry no gear in this view).
- Vessel events are capped at 1000 per window (flag `truncated` in API).
- Ports come from port-visit events; names like "GHANA" / "JUBILEE FIELD" are GFW anchorage labels and need curation.
- No live data seen after mid-Oct 2026 in vessel events; check freshness tile.

## Next steps
1. Look at the UI, fix layout. Provide the design image.
2. Get an AISStream key, run the 10-15 min Ghana box test.
3. Phase 3 watch flags from loitering/gap events (data already reachable).
4. Official MPA boundary source.

## Logins needed from you
- AISStream key (optional). Nothing else.
- Run: `apps/api/.venv/Scripts/python -m uvicorn main:app --port 8000` (in apps/api) and `npm run dev` (in apps/web).

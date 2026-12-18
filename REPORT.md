# REPORT (session 6: markers and filters)
Live: https://mariscope-xi.vercel.app (deployed from commit 79b72f7 with the CLI; env vars untouched).

## Done
- Markers redrawn crisp: icons are rasterised at the device pixel ratio (never scaled up), about 17-24 px, each with a light outline; one triangle colour per gear; vessels draw above effort dots.
- Radar rings: thicker stroke, no blur, quiet light grey. Effort dots: no blur, more opaque, radius grows with zoom.
- Habitat keeps the real grid blocks; new "Smooth look" toggle (off by default) blends neighbouring blocks for display only.
- Gear or date change fits the map to the results; if there are none, a "No results" message shows on the map and in the sidebar.
- Mobile: map 55% of the screen, slim title, filters and limits collapsed, six tabs fit at 390 px, period table readable.

## Radar 858 vs 881, flags 91 vs 89
Not a bug. The default 90-day window slides when GFW's data end moves: 12 Sep to 11 Dec gives 881 radar and 89 flags; 15 Sep to 14 Dec gives 858 and 91. Fresh GFW pulls match the cache exactly.

## Skipped or caveats
- NOAA ERDDAP was unreachable from this PC, so habitat screenshots use the cached 12 Sep to 11 Dec range.
- Screenshots are in docs/screenshots-local-v3 (not committed); README images were refreshed.
- The daily workflow still needs `VERCEL_TOKEN` (see session 4).

---

# REPORT (session 5: UI polish)
Live: https://mariscope-xi.vercel.app (deployed from commit 70a0bc2 with the CLI; env vars untouched).

## Done
- Tabs (Overview, Fishing, Vessels, Habitat, Flags, Reports) with filters on top; each tab draws only its own map layers (Overview: effort and vessels).
- Marker shapes: vessels triangle, flags diamond, ports square, radar hollow neutral ring. Radar and flags cluster at low zoom. Collapsible legend with the same shapes; colour bars with units for sea temperature and chlorophyll.
- One fixed colour per gear everywhere; habitat charts use a separate palette. Sentence-case gear names, axis units, light legend text.
- One "Limits" popover on the map states the caveat once; repeats trimmed. Dates read like 15 Sep 2026. Period table: neutral change, date ranges in headers, seasonal/coverage note, fixed mobile spacing.
- Vessel hover tooltip and click popup (name, flag, gear, distance to shore, last event, photo slot that says no photo is in public data). Flag type shows in popup and filter.
- Mobile: map 55% of the screen, slim title, filters and limits collapsed, nothing hidden. "Gear types" tile replaced by Watch flags. One-line data-driven observation on Overview.
- Dark basemap (OpenFreeMap "dark", recoloured so sea is navy and land lighter): kept, effort reads much better. Attribution kept.

## Radar 858 vs 881, flags 91 vs 89
Not a bug. The default 90-day window slides when GFW's data end moves: 12 Sep to 11 Dec gives 881 radar and 89 flags; 15 Sep to 14 Dec gives 858 and 91. Fresh GFW pulls match the cache exactly.

## Skipped or caveats
- Habitat for the newest range could not be tested live: NOAA ERDDAP was unreachable from this PC, so habitat screenshots use the cached 12 Sep to 11 Dec range. The live site has habitat data from its last build.
- Native date pickers still show the browser's locale format; the "Period:" line beside them is always unambiguous.
- The daily workflow still needs `VERCEL_TOKEN` (see session 4).
- Screenshots are in docs/screenshots-local-v2 (not committed); README images were refreshed.

---

# REPORT (session 4: make public and host)

**Live site: https://mariscope-xi.vercel.app** (static build on Vercel, no server at runtime).

## What was done
1. **Pre-public scan** (whole history, 11 commits, and working tree): the GFW token was never committed (checked by searching every revision for its exact value), `.env` was never tracked,
   no key-like strings, no machine paths, no cache or data files, largest tracked file about 0.5 MB (screenshots). One personal item was found: every commit carried the author's real Gmail address.
   I rewrote the history to your GitHub noreply address (`<id>+YoungKing-Joshua@users.noreply.github.com`), force-pushed while the repo was still private, and confirmed 0 matches remain locally and on GitHub.
   A backup of the old history is at `..\mariscope-backup.bundle` (outside the repo; it still holds the old email, delete it when you are happy).
2. **Presentable**: MIT `LICENSE` for the code, README with live URL, screenshots, run instructions, a data-licence table (GFW, NOAA, Marine Regions, OSM) and the limits text. Footer keeps "Powered by Global Fishing Watch." linked. No ads, no paid features.
3. **Vercel**: project `mariscope`, production alias above. `vercel.json` runs `scripts/build-static.sh`, which fetches fresh data (`export_static.py`) and builds with `VITE_STATIC=1`.
   `GFW_API_TOKEN` was copied from `.env` into Vercel as a sensitive production variable (never printed). Verified: token absent from the built site and the data files.
   Live checks in headless Chrome (desktop 1440 px and mobile 390 px): map renders, gear and flag filters and the habitat toggle work, panels load with no skeletons or errors left, no failed requests, no calls to `/api`,
   CSV and PDF links return 200, footer credit and limits text present, no horizontal scroll on mobile.
4. **Daily refresh**: `.github/workflows/daily-refresh.yml` runs at 06:30 UTC and redeploys; the Vercel build downloads fresh data itself. No data is ever committed, so git history stays small.
   If a build fails (GFW or NOAA down), the last good site stays live. The site shows "Saved snapshot generated <date>" so freshness is visible.
5. **Public**: the repo `YoungKing-Joshua/mariscope` is now public (checked anonymously: HTTP 200), detected as MIT, with the live URL in its description and homepage field.

## Decisions
- Fetch data at build time on Vercel instead of committing data or using a server: simple, no history bloat, token stays in Vercel's encrypted store. The GitHub secret for the GFW token is therefore not needed.
- Snapshot period is fixed to the 90 days ending at GFW's latest day; the date pickers are disabled on the live site (existing static-mode behaviour, unchanged).
- Rewrote history (safe because the repo was private with no collaborators) rather than publishing a personal email.
- Fixed two deploy blockers only: `package-lock.json` did not match `package.json` (lock had Vite 8 and TypeScript 7, package.json asks for Vite 7 and TypeScript 5), so I regenerated it and rebuilt; and Vercel's Python is externally managed, so the build uses a venv. App behaviour is unchanged.

## What failed / not done
- `vercel git connect` failed ("make sure you have access to the repository"): the Vercel GitHub app is probably not installed for this account. So there is no push-to-deploy; deploys come from the daily workflow or `vercel deploy --prod`.
- **The daily workflow has not run yet**: it needs `VERCEL_TOKEN` (below). Until you add it, the site stays on the 2026-12-18 snapshot.
- The earlier caveats still hold: no AISStream key (no live positions, no "moving together"), MPA drawn only as an approximate box, no front-end tests, `docs/design/overview.png` missing.

## Steps you must do yourself
1. Create a Vercel token at https://vercel.com/account/tokens (scope: your account), then run in a terminal: `gh secret set VERCEL_TOKEN -R YoungKing-Joshua/mariscope` and paste it when asked.
2. Test it once: `gh workflow run "Daily data refresh" -R YoungKing-Joshua/mariscope`, then check the Actions tab. (Needs the repo's Actions to be enabled; they are by default.)
3. Optional: install the Vercel GitHub app (Vercel dashboard, Project, Settings, Git) if you want push-to-deploy as well.
4. Delete `..\mariscope-backup.bundle` once you no longer need it.

---

# REPORT (session 3, earlier)

## Decisions
- **Habitat mask**: use the Marine Regions EEZ polygon (it stops at the coastline and excludes lakes and rivers) as the open-water test. Coarse 0.2 deg
  habitat cells are split into 0.05 deg pieces and kept only if the centre is inside the EEZ. No new dependency (numpy point-in-polygon).
- **Speed**: three layers, no new infrastructure.
  1. Disk cache in `apps/api/.cache` (git-ignored) for every heavy endpoint and for raw event pages, so API restarts keep results.
  2. A background warm-up at API start precomputes the 30, 90 and 180 day ranges ("Quick" buttons).
  3. Each panel loads on its own (skeleton, elapsed seconds, retry on error); stale requests are cancelled; typing dates waits 0.8 s before loading.
  Also: the two periods of the summary and the three event types of the flags are fetched in parallel; GFW/NOAA calls retry with back-off.
- **Vessels step skipped**: still no `AISSTREAM_API_KEY`, so no coverage test, no live positions, no "moving together" flag.
- **Wording**: flags say "indicator to review"; the AIS-gap text no longer says "deliberate switch-off" (now: GFW's model rates it possibly intentional,
  a statistical guess, and most gaps have ordinary causes). Report rows say "Indicator: ...". Limits text is now also pinned on the map.

## What works (verified)
- 19 automated tests pass (`apps/api/tests`): date validation, previous-period maths, CSV credit and limits, EEZ-edge distance, event clipping,
  flag rules (gaps, loitering, encounters dedupe, MPA box, edge), no accusatory words in flag text, open-water mask, habitat comparison sums,
  port classification, vessel last position and distance to shore. Tests use fake events and an isolated cache: they never call GFW or touch real data.
- Timing on the default range after warm-up: effort 0.1 s, vessels/flags/detections <0.03 s, habitat 0.3 s, summary 1.8 s. Cold custom ranges: ~20-60 s for the slowest panels.
- Habitat now draws only over open water inside the EEZ (docs/screenshots/habitat.png). Mask is checked by tests (open sea in, inland and Lake Volta out).
- Keyboard: 70 tab stops in a sensible order, "Skip to map" link, visible focus ring (teal) on buttons, links, inputs and charts, buttons for all lists.
- Contrast: every text colour on the navy panels is at least 5.7:1 (most 8:1 or more); chips and inputs use a lighter border (about 4.4:1 vs. the page).
- Desktop and mobile re-checked in headless Chrome; new screenshots in docs/screenshots (desktop, mobile, habitat, loading).
- Static export and `VITE_STATIC=1` build still work. Normal build works.

## What failed / skipped / caveats
- AISStream: skipped (no key). Vessel positions remain last fishing-event positions.
- Vessel tracks: still 403/404, so no "moving together".
- Official MPA polygon: still not found; only the published extent box is drawn and labelled approximate.
- The first request for a new custom date range is still slow (20-60 s for habitat, flags, summary) because GFW and NOAA are slow. It is now visibly in progress, not broken.
- Habitat cells are clipped to the EEZ, so no habitat colour shows outside it (including the neighbouring countries' waters).
- Screen-reader support is basic (labels, roles, live status); the map itself is not keyboard-navigable, the lists beside it are.
- Tests cover the data logic only; there are no front-end tests.
- `docs/design/overview.png` still does not exist.

## Next steps
1. Get an AISStream key and run the 10-15 min Ghana test; add live positions only if coverage is good.
2. Request the gazetted MPA coordinate schedule from Ghana's Fisheries Commission and draw the true polygon.
3. Add front-end tests; add the design image so the styling can be matched.

## Logins you must do
- None required. Optional: `AISSTREAM_API_KEY` (aisstream.io) for step 3 of this brief, Copernicus Marine for currents.

Read CLAUDE.md and docs/design/overview.png first.

Goal tonight: Phase 0, Phase 1, and the start of Phase 2.
Work on your own. Use sensible defaults.

1. Data test. Using .env, check what GFW really
   returns for Ghana's EEZ: fishing effort, vessel
   lookup, events, and whether vessel tracks exist.
   If AISSTREAM_API_KEY is set, listen to a Ghana
   bounding box for 10 to 15 minutes. Report message
   counts, unique vessels and where coverage is thin.
   If it is missing, skip and say so.
2. Pick the vessel data path (live positions or GFW
   events) from what you found. Record why.
3. Scaffold apps/web and apps/api. The API proxies
   and caches GFW. The browser never sees a token.
4. Build the map: Ghana EEZ, coastline, ports,
   fishing-effort layer, date and gear filters,
   summary tiles and charts, and a vessel hover card
   and panel using the path you chose.
5. Use real data wherever the test shows it works.
   Label anything else SIMULATED.
6. Run it, fix errors, commit in small steps.
   Create a private GitHub repo named mariscope
   if none exists, and push.
7. Finish with REPORT.md and docs/DATA_NOTES.md.

Rules: keep .env out of git before the first
commit, never print secrets, no Claude co-author
on commits. If blocked, skip and continue.

#!/usr/bin/env bash
# Build the static site: fetch fresh data (needs GFW_API_TOKEN in the environment), then build the web app.
# Used by Vercel (see vercel.json). The token is read server-side only and never reaches the built site.
set -euo pipefail
python3 -m venv /tmp/mariscope-venv
/tmp/mariscope-venv/bin/pip install -q -r apps/api/requirements.txt
(cd apps/api && /tmp/mariscope-venv/bin/python export_static.py)
cd apps/web && VITE_STATIC=1 npm run build

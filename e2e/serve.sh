#!/usr/bin/env bash
# Runs the built app on an empty local server, with stand-ins for Google and sub-x.
set -euo pipefail
export CI=1 WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true
state=.wrangler/e2e
rm -rf "$state" && mkdir -p "$state"
node e2e/keys.ts
npx vite build
# The app-key version's database, with invented data to move.
npx wrangler d1 migrations apply old --config e2e/wrangler.jsonc --local --persist-to "$state/data"
npx wrangler d1 execute old --config e2e/wrangler.jsonc --local --persist-to "$state/data" --file e2e/old.sql
exec npx wrangler dev --config e2e/wrangler.jsonc --port 8798 --persist-to "$state/data" --var APP_KEY:invented-old-app-key-0123

#!/usr/bin/env bash
# Runs the built app on an empty local server, with stand-ins for Google and sub-x.
set -euo pipefail
export CI=1 WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true
state=.wrangler/e2e
rm -rf "$state" && mkdir -p "$state"
node e2e/keys.ts
npx vite build
exec npx wrangler dev --config e2e/wrangler.jsonc --port 8798 --persist-to "$state/data"

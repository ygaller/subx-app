#!/usr/bin/env bash
# Runs the built app with a fresh local database and invented workouts.
set -euo pipefail
export CI=1 WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true
state=.wrangler/e2e
rm -rf "$state" && mkdir -p "$state"
npx vite build
node e2e/seed.ts > "$state/seed.sql"
npx wrangler d1 migrations apply subx-app --local --persist-to "$state"
npx wrangler d1 execute subx-app --local --persist-to "$state" --file "$state/seed.sql"
key=$(node --input-type=module -e 'import { APP_KEY } from "./e2e/plan.ts"; console.log(APP_KEY)')
exec npx wrangler dev --port 8798 --persist-to "$state" --var "APP_KEY:$key"

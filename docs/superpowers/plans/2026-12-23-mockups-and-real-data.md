# Mockups and Real Data Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Settle how the app looks and what sub-x really returns, before building the app.

**Architecture:** Mockups are standalone HTML with invented data. A local script, run by the user, then captures real responses into a gitignored folder. The plan for sync, app, alerts, Garmin, calendar and sharing is written after both, because it depends on their results.

**Tech Stack:** HTML/CSS/JavaScript for mockups; Node 22+ and TypeScript for the script.

**Spec:** `docs/superpowers/specs/2026-12-23-subx-client-design.md`

## Global Constraints

- English interface; coach text exactly as written, with direction set per paragraph.
- Week starts on Sunday.
- No real UI before the user approves the mockups.
- No personal data, credentials or real responses in the repo.
- The user types the sub-x password; it is never passed as an argument, printed or saved.

## Review Focus

- Hebrew note containing paces and distances: numbers stay in reading order.
- Very long workout name or note: wraps without hiding actions.
- Step with an unknown type: raw values stay visible.
- Week with no published workouts: says so, and doesn't look like an error.
- Rejected sign-in in the sample script: explains it without printing the response body or password.

### Task 1: Clickable mockups

**Files:** Create `docs/mockups/app.html` (screens) and `docs/mockups/index.html` (phone and desktop viewer).

- [x] Build week, workout, changed workout, move day, settings, empty week, offline and sign-in problem states.
- [x] Check at 390 px and 1280 px, light and dark: no horizontal overflow, no console errors, Hebrew and paces in order.
- [x] Open a pull request and get the user's approval of the look. **Gate: do not continue without it.**

### Task 2: Real data sample

- [x] Read the plan and its data format in the user's own signed-in browser session. This replaced the planned sample script, so no password was needed.
- [x] Record the findings in the spec, with no real workouts or personal data.

### Task 3: Confirm a Worker can reach sub-x

**Files:** Create `package.json`, `wrangler.jsonc`, `src/worker/index.ts`, `src/worker/subx/access.ts`, `test/access.test.ts`.

**Interfaces:** Produces `classifyAccess(res: Response): 'ok' | 'signed-out' | 'bot-check' | 'unavailable'`.

- [ ] Test first: 200 is `ok`; 401 is `signed-out`; any status with header `cf-mitigated: challenge` is `bot-check`; 429 without it and 5xx are `unavailable`.
- [ ] The user signs in to Cloudflare with `npx wrangler login`.
- [ ] Deploy a Worker that makes one request without credentials per hour and stores only the classification. Expected: `signed-out`.
- [ ] If it reports `bot-check`, stop and discuss asking sub-x for access. Otherwise write the plan for sync, app, alerts, Garmin, calendar and sharing.

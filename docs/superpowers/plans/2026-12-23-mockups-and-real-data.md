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

- [ ] Build week, workout, changed workout, move day, settings, empty week, offline and sign-in problem states.
- [ ] Check at 390 px and 1280 px, light and dark: no horizontal overflow, no console errors, Hebrew and paces in order.
- [ ] Open a pull request and get the user's approval of the look. **Gate: do not continue without it.**

### Task 2: Real data sample

**Files:** Create `scripts/sample-subx.ts`, `scripts/redact.ts`, `test/redact.test.ts`, `package.json`, `tsconfig.json`. Modify `.github/workflows/ci.yml` to run tests.

**Interfaces:** Produces `redact(value: unknown): unknown`, replacing values under identity, email and token keys at any depth and leaving workout fields unchanged.

- [ ] Write a failing test: `redact({userEmail:'a@example.com', workout:{workoutName:'Easy', steps:[]}})` equals `{userEmail:'[redacted]', workout:{workoutName:'Easy', steps:[]}}`; confirm it fails, implement, confirm it passes.
- [ ] Write the script: hidden password prompt, Firebase sign-in, then read-only calls to `workout/getWorkouts`, `workout/runnersWeeklyWorkoutPlan` and `activity/getSummaries`; save redacted responses to `samples/`. It never calls `workout/garminSync`.
- [ ] The user runs it. Record field names, units, date handling, pace format and the chosen read endpoint in the spec, with no real values.
- [ ] If the data contradicts the design or mockups, stop and ask. Otherwise write the next plan.

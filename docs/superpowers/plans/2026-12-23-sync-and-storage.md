# Sync and Storage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Fetch the sub-x plan, store it, and record what the coach changed.

**Architecture:** Only `src/worker/subx/` knows sub-x's format. It produces normalized workouts, a pure function compares them with stored ones, and `sync.ts` writes the result to D1 in one batch.

**Tech Stack:** TypeScript, Cloudflare Workers, D1, Vitest with a local D1 from `wrangler`.

**Spec:** `docs/superpowers/specs/2026-12-23-subx-client-design.md`

## Global Constraints

- A failed or malformed response never changes the saved plan.
- An emptied week needs a second check before it is applied.
- At most one sync a minute; wait an hour after a bot check; never disguise the client.
- Ticks and moved days survive the coach's edits.
- Dates use the athlete's time zone. Without one, sync does not run.
- No login, token or email in logs, D1 or errors.

## Review Focus

- Workout stored at local midnight across a daylight saving change: keeps its calendar date.
- Coach replaces a workout, so its `_id` changes: treated as an edit; the tick is kept.
- Unknown unit or target: raw value kept, sync still succeeds.
- Two syncs at once (schedule plus app open): only one calls sub-x.
- Removed workout that comes back: visible again, state kept.

### Task 1: Normalize workouts

**Files:** `src/shared/plan.ts`, `src/shared/dates.ts`, `src/worker/subx/normalize.ts`, `test/normalize.test.ts`

**Interfaces:** `Workout { id, date, name, notes, steps }`; `normalizeWorkouts(body: unknown, timeZone: string): Workout[]`; `localDate(instant, timeZone)`, `addDays(date, n)`, `weekStart(date, startDay)`.

- [x] Tests first, then implement.

### Task 2: Compare plans

**Files:** `src/worker/diff.ts`, `test/diff.test.ts`

**Interfaces:** `diffPlan(stored: StoredWorkout[], fetched: Workout[]): PlanDiff` with `added`, `changed`, `replaced`, `removed`.

- [x] Tests first, then implement.

### Task 3: sub-x client

**Files:** `src/worker/subx/client.ts`, `test/client.test.ts`

**Interfaces:** `SubxError.kind: 'login' | 'bot-check' | 'unavailable' | 'malformed' | 'key'`; `findApiKey`, `signIn`, `getWorkouts`.

- [x] Tests first, then implement.

### Task 4: Sync

**Files:** `migrations/0002_plan.sql`, `src/worker/sync.ts`, `src/worker/index.ts`, `test/sync.test.ts`

**Interfaces:** `syncPlan(env, { now, fetcher }): Promise<'synced' | 'skipped' | 'not-set-up' | ErrorKind>`

- [x] Tests first, then implement. Until setup is complete, the schedule keeps running the access check.

# Past primary races: plan

**Goal:** allow any number of past primary races and at most one upcoming one.
**Spec:** `docs/superpowers/specs/2026-12-26-past-primary-races-design.md`

## Review focus

- "Today" near midnight, in a time zone far from UTC.
- A past primary race moved to a future date.
- An existing database with a primary race keeps it after the migration.
- A new race whose date changes between past and future before the checkbox is touched, and after.

## Task 1: Storage and saving

Files: `src/worker/schema.ts`, `src/worker/routes.ts`, `test/database.test.ts`, `test/routes.test.ts`

- [x] Failing tests: the migration keeps races and allows two primaries; past primaries survive a new upcoming one;
  a past primary doesn't replace the upcoming one; moving one ahead does; today follows the runner's time zone.
- [x] New `MIGRATIONS` entry: `DROP INDEX races_primary`. Never edit released entries.
- [x] `PUT /api/races/:id`: clear other primaries only if the race is upcoming, and only among upcoming races.
- [x] `npm test`

## Task 2: Screens

Files: `src/app/Races.tsx`, `src/app/Month.tsx`, `e2e/plan.ts`, `e2e/screens.spec.ts`

- [x] Failing browser tests: the tag on a past race, and adding a past primary race by hand.
- [x] `Draft.primary` is null until touched. Then the default depends on the date: ticked only for an upcoming race when
  there is no other upcoming primary.
- [x] Tag, month label, form text and search text as in the spec.
- [x] `npm run typecheck && npm test && npm run e2e`

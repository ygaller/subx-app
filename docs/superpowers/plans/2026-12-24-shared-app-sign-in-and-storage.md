# Shared app: sign-in, storage per runner, notifications and the move

**Spec:** `docs/superpowers/specs/2026-12-24-shared-app-design.md`. **Screens:** `docs/mockups/shared.html`.

**Goal:** runners sign in with sub-x, and each one's plan, ticks and settings live in a separate database.

**Architecture:** `index.ts` checks Google's signature on the one-hour token and opens the runner's Durable Object.
The object runs the existing routes on its own SQLite database, through an adapter with D1's interface.

Built on the `shared-app` branch. The live app keeps running from `main` until the owner approves the move.

## Constraints

- The runner's id comes only from the verified token, never from a request. The one exception is the calendar
  address, which a directory looks up by its hash.
- The server never stores or logs a token, password, email or anything from Garmin.
- Only `POST /api/start` creates a database. After deletion every other route answers 410, so another device that
  is still signed in can't bring the data back.
- One bot check pauses sub-x requests for every runner for an hour.

## Tasks

1. **Server:** `verify.ts`, `database.ts` (adapter), `schema.ts`, `runner.ts`, `directory.ts`, `index.ts`. Sync and
   Garmin take the token instead of the login. The app key, stored login, hourly check and server-sent alerts go.
2. **App:** `session.ts` (renewal token in the browser), `SignIn.tsx`, `Privacy.tsx`, sign out and delete in Settings.
   Another account signing in on the same device never sees or sends the previous one's saved data.
3. **Separation tests:** the real server with stand-ins for Google and sub-x, two runners on every route, and
   expired, altered, foreign and swapped tokens.

4. **Notifications:** the server wakes the phone at its check times with an empty message. `sw.ts` renews the session,
   checks the plan and keeps one notification. `check.ts` decides what it says.
5. **Moving the owner's data:** `old.ts`, temporary. The first sign-in on a device that was unlocked with the app key
   copies the old database into the runner's own. The old one keeps its copy until the owner has checked the result.

## Later

Security review, publishing over the current app with the owner's go-ahead, deleting the old data and secrets, trial.

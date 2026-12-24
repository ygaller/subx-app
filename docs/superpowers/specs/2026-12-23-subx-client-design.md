# Personal sub-x training plan client

## Context

Your coach publishes your weekly running plan on sub-x. Its site is dated, hard to read, poor on a phone, and doesn't make plan changes obvious. This app shows the same plan as a clear week you can work through in any order, on your Android phone and Mac, and alerts you when the coach changes something. The coach may recommend it to other trainees, who would each install their own copy.

**Success:** you open one icon, see what is left this week, understand a workout at a glance (including Hebrew notes), and don't need sub-x's own site week to week.

## What you decided

- **Home:** whole week, starting Sunday. Workouts aren't tied to their planned day.
- **Tracking:** tick workouts off yourself; synced across your devices.
- **Moving:** choose another day within the week, in this app only.
- **Alerts:** one grouped notification per check, held between 22:00 and 07:00.
- **Garmin:** already connected to sub-x; send only when you tap the button.
- **Extras:** private calendar feed.
- **Language:** English interface; coach text exactly as written, including Hebrew.
- **Hosting:** your existing free Cloudflare account.
- **Mockups first:** no real UI is built until you approve the screens.
- **Look:** the approved screens in `docs/mockups/`, using the Obsidian colors (near-black, orange to amber, gold for changes, green for done). Starts in dark; light and "same as device" are in Settings. Font: Rubik, which supports Hebrew.
- **Repo:** public. Each trainee installs their own copy; no central data.

**Not included:** editing the coach's plan, reporting ticks to the coach, shared accounts, app stores, direct Garmin access.

**Why no direct Garmin access:** Garmin's personal API is easy to set up but pull-only, and its Training API is listed only for businesses. Sub-x already sends workouts to the watch and holds activity summaries. Reconsider if you later want health data or deeper run analysis.

## What sub-x looks like (from its public web code)

- Sign-in is Firebase email/password; the API is `https://serversubx.onrender.com` with a bearer token.
- Reads: `GET workout/getWorkouts?from=&to=` and `POST workout/runnersWeeklyWorkoutPlan {startDate}`. Activities: `GET activity/getSummaries`.
- Garmin: `POST workout/garminSync`, with the whole workout record as its body.
- Workout: `_id`, `dateObject`, `workout { workoutName, workoutNotes, steps[] }`.
- Steps: `WorkoutStep` or `WorkoutRepeatStep` (`repeatValue`, nested `steps`); intensity WARMUP / INTERVAL / RECOVERY / COOLDOWN; duration DISTANCE / TIME / OPEN (until lap press); target PACE / HEART_RATE / OPEN; optional `runnerPace` in seconds or text.
- Only sub-x's own origins pass CORS, so a server must make the calls.

### Confirmed from a signed-in session (2026-12-23)

- **Read endpoint:** use `getWorkouts` with a date range. It returns the same records and `_id`s as the weekly endpoint, already includes `runnerPace`, and carries no profile data. The weekly endpoint also returns name, email, phone number and more, so sync must not use it.
- **Envelope:** `{ message, status, success, severity, hasValue, value }`; the data is in `value`.
- **Dates:** `dateObject` is midnight in the athlete's time zone, written in UTC. In Israel in winter, a Monday workout is stored as Sunday 22:00Z. The nearest UTC midnight gives the date without knowing the zone; never cut the date from the string. The time zone in Settings only decides what "today" is and when quiet hours apply, so travelling never moves a workout.
- **Values:** `durationValue` is a string. `targetValue` is `"EASY"` or a number of seconds relative to the athlete's base pace. `runnerPace` is `"EASY"` or seconds per km.
- **Quirk:** some cool-downs have target `"EASY"` with a numeric `runnerPace`. The target wins: show "Easy".
- **Names** can be Hebrew, have stray leading spaces, or be shorthand such as `400/200`. The summary line must come from the steps.
- **Notes** are often empty. Screens must look complete without one.
- **Structure:** a workout can have several different repeat blocks, or several plain steps at rising paces. Warm-ups can be timed, so totals are approximate ("about 9 km").
- **Activities:** `getSummaries` returns Garmin runs with distance, duration, pace and heart rate. Automatic tick suggestions are possible later.

### Effort shown in the charts

- Bar height follows pace continuously, so a gradual progression is visible.
- Color: easy for `"EASY"`, zones 1-2, or 20 s/km or more slower than base pace; hard for zones 4-5 or more than 10 s/km faster; steady otherwise.
- Base pace is derived as `runnerPace - targetValue` from any numeric step. If none exists, numeric paces are shown as steady.

### Access risk

On 2026-12-23 the backend briefly answered plain requests with a Cloudflare bot check (429), then returned to normal (401 without a token). Therefore:

- Before building sync, confirm that a deployed Worker gets the normal 401.
- Recognize a bot check, wait at least an hour, keep the saved plan, and tell the user. Never disguise the client or try to pass the check.
- Not seen yet: heart rate targets, open-ended steps, a non-empty note, and the Garmin sync response.

## Approach

One Cloudflare Worker serves the app and API, runs the hourly check, and stores data in D1 (Cloudflare's database). The front end is an installable web app (PWA): in Chrome on Android, "Add to Home screen". No store and no APK.

Alternatives considered: GitHub Actions + Pages (public site, late checks, no live refresh) and Mac-only (phone works only while the Mac is reachable).

**Stack:** TypeScript, React + Vite, Hono, D1, Vitest, Playwright, `@block65/webcrypto-web-push`.

```
sub-x  <--hourly / on refresh--  your Worker  --> your D1
                                      |--> web app (phone, Mac)
                                      |--> push notifications
                                      '--> private calendar feed
```

## How it behaves

**Week (home)**
- Previous/next week, "3 of 5 left", and one card per workout: day, name, total when it can be calculated, key set, start of the note, and a changed badge.
- Done workouts stay visible but quieter. Rest days take little space.
- On a wide screen, the list and the selected workout sit side by side.

**Workout**
- Workout-shape graphic, full note, and steps in large text with repeats grouped.
- Actions: Done, Move to another day, Send to Garmin.
- After a change, shows what was there before and what is there now.
- Unknown step types show their raw values rather than disappearing.

**Hebrew**
- Direction is set per paragraph (`dir="auto"`), line breaks are kept, and numbers and paces are isolated so `5×1 km @4:35` doesn't scramble. Applies to names, notes, notifications and calendar entries. The font must include Hebrew.

**Checking for updates**
- Hourly, on open if the data is over 10 minutes old, and on manual refresh (at most once a minute).
- Covers last week through five weeks ahead; older weeks stay stored.
- Allows for a slow-starting sub-x server. A failed or malformed response never replaces the saved plan. If a whole week disappears, a second check must confirm it.
- The app always shows "Updated X ago". If sign-in is rejected, or checks fail for 24 hours, you get one alert and a banner.

**Detecting changes**
- Compares normalized name, notes, date and steps, so irrelevant metadata causes no alerts.
- Matches by `_id`, then by date, because sub-x may replace the record when the coach edits it. Ticks and moved days survive edits.
- If the coach changes the date of a workout you moved, your day is kept and the alert says so. If the new date is in another week, your move is cleared.
- The first import sends no alerts.

**Garmin**
- The button is always shown. Each send first asks sub-x whether Garmin is connected, and explains how to connect it if not.
- Fetches the workout fresh from sub-x just before sending. No automatic retries, to avoid duplicates on the watch.
- Shows sent, failed, or "unknown, check your watch". Warns if the workout changed after sending.
- Sends the coach's original date. Using your moved day is added only if a test shows sub-x supports it.

**Calendar**
- All-day events on your chosen day, with steps and full notes. Google decides how often it refreshes.

**Offline**
- The app and saved weeks open without a connection. Ticks and moves queue and sync later; the latest one wins. Refresh and Garmin need a connection.

## Installing a copy (you and other trainees)

- Each copy lives entirely in that person's own Cloudflare account. There is no shared server, telemetry, or way for one copy to see another.
- Goal: a "Deploy to Cloudflare" button in the README, with no terminal needed. If it can't create the database and prompt for secrets reliably, fall back to a short command-line guide.
- Only three values to enter: sub-x email, sub-x password, and an app key. Everything else is generated on first run.
- A month view sits beside the week: a chart, distance and done or changed mark per day, and the selected day's workout. The three months before the first check are loaded once, without news; those weeks and months show no done count.
- Loading time zone rules takes about 14 ms, more than the free plan's 10 ms. Checks and plan requests therefore use UTC dates, and the user's offset is saved until its next daylight saving change.
- Alerts are sent only by the hourly check, to each device that turned them on. Changes already seen in the app are skipped. If no device can be reached, the next check tries again. Locking a device turns its alerts off.
- Garmin: if the plan on sub-x differs from what the app shows, nothing is sent and the app refreshes first.
- The calendar link holds a random token. It works without the app key, only shows workouts, and can be replaced in Settings.
- Colors are Obsidian (default), Earth or Blue, each in dark and light, chosen per device in Settings.
- Time zone comes from the first device unlocked and can be changed in Settings; week start (default Sunday) and quiet hours are in Settings.
- README covers setup, phone installation, updating, changing the password, and removing everything. It says plainly that this is unofficial and may break if sub-x changes.

## Security and privacy

- `SUBX_EMAIL`, `SUBX_PASSWORD` and `APP_KEY` are encrypted Worker secrets. They never go in the repo, D1, logs or the browser. **You type the password into a hidden secret prompt, never into chat.**
- The notification keys, session-signing key and calendar token are generated on first run and kept in that copy's private D1.
- Each device is unlocked once with `APP_KEY` (at least 20 characters, attempts rate-limited), which you keep in your password manager. The session is a signed, HttpOnly, Secure, SameSite=Strict cookie lasting one year. Changing the key signs out every device.
- Every API route needs that session, and writes also check the request origin. The calendar uses its own unguessable link, replaceable in Settings.
- **Public repo `ygaller/subx-app`:** MIT license; no real plan data, email or app address; invented test data; real samples gitignored; commits use your GitHub no-reply address; secret scanning and push protection on. It exposes how sub-x's undocumented API works, so ask your coach before promoting it.

## Project layout

- `docs/mockups/` – clickable HTML mockups
- `src/shared/` – plan types and formatting of paces, durations and totals
- `src/worker/subx/` – sign-in, API client, validation and normalization (the only code that knows sub-x)
- `src/worker/` – `sync.ts`, `diff.ts`, `push.ts`, `calendar.ts`, `auth.ts`, `routes.ts`
- `src/app/` – week, workout, settings, offline queue, service worker
- `migrations/` – `workouts`, `user_state` (done, moved day), `changes`, `garmin_sends`, `push_subscriptions`, `sync_state`, `settings`
- `scripts/sample-subx.ts` – run by you; hidden password prompt, saves nothing but the responses
- `wrangler.jsonc`, `.github/workflows/ci.yml`, `README.md`, `LICENSE`

## Milestones (one PR each, merged when CI passes)

0. **Setup:** set the no-reply commit address for this repo, save this design to `docs/superpowers/specs/`, write the detailed implementation plan, create the public repo, CI.
1. **Mockups:** clickable week, workout, changed-workout, move-day and settings screens, at phone and desktop sizes, light and dark, with invented Hebrew and English data. **Stop here until you approve; revise as needed.**
2. **Real data:** you run the sample script; I confirm fields, paces, dates and which read endpoint to use. If the data contradicts the design or mockups, I come back to you.
3. **Sync and storage:** sub-x client, D1, hourly check, change detection.
4. **App:** device unlock, the approved screens, done/move, offline, install. First deployment; usable from here.
5. **Alerts:** notifications, quiet hours, before/after view.
6. **Garmin and calendar.**
7. **Sharing:** deploy button and README, tested as a fresh install.

Behavior is written test-first.

## What I need from you

1. **Milestone 1:** approve the mockups.
2. **Milestone 2:** run the sample script and type your sub-x password.
3. **Milestone 4:** run `npx wrangler login`, enter the three secrets when prompted, and unlock your phone and Mac.
4. **Milestone 5:** allow notifications on the phone.
5. **Milestone 6:** approve one real Garmin test send, and add the calendar link in Google Calendar.
6. **Milestone 7:** try the fresh install, ideally with your coach or another trainee.

## Verification

- **Unit:** normalization, pace/time/distance formatting, matching after record replacement, change detection, quiet hours and daylight saving, calendar output with Hebrew.
- **Worker + local D1:** failed, slow, malformed and empty responses keep the saved plan; locked-out requests are rejected; Garmin sends are never retried; first run generates its keys once.
- **Browser (Playwright):** phone and desktop sizes compared with the approved mockups, mixed Hebrew/English screenshots, tick and move offline then sync, keyboard use and contrast.
- **Live:** compare two real weeks against sub-x field by field; check that processing stays under Cloudflare's free 10 ms limit; confirm the hourly check runs.
- **On your phone:** install, open in airplane mode, receive a test alert, and confirm the test workout reaches the watch.
- **Public repo:** before the first push and each merge, check files and commit history for personal data and secrets.

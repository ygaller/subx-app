# Garmin runs in the calendar

Status: approved 2026-12-26.

## Context

The app shows only what the coach planned. You want your past Garmin runs in the same calendar (runs only, no walks or other activities), with a control to show the coach's plan, the Garmin runs, or both. I take the purpose to be comparing what you ran with what was planned.

sub-x already holds Garmin activities, and its own site reads them by date range with `GET activity/getSummaries?from=&to=`. The app can use the same request with the runner's existing sign-in.

**Two sources are needed:** you confirmed that sub-x doesn't have your runs from before you joined. Older runs come from a file you export from Garmin Connect. Newer runs keep coming from sub-x.

### Decided by the owner
| Question | Choice | Rejected |
|---|---|---|
| Where runs are kept | On the device only | Nowhere (slow, not offline); on the server (reverses the rule that Garmin data is never stored there) |
| Loading history | A "Load all my runs" button | As you browse; automatically |
| Runs from before sub-x | Import a Garmin Connect export file, read on the device | Showing only what sub-x has |
| Plan and run on one day | Separate entries | Combined, which needs guessing which run belongs to which workout |
| Performance of each run | An absolute score, using the resting and maximum heart rate you enter | A score relative to recent weeks |

## Performance score

An estimate of VO2max from one run: how fast you ran for how hard your heart worked. Higher is better. The scale is fixed, so runs from any year can be compared.

```
v      = meters per minute
oxygen = -4.60 + 0.182258·v + 0.000104·v²          (Daniels and Gilbert)
effort = (average HR - resting) / (maximum - resting)
score  = (oxygen - 3.5) / effort + 3.5
```

Example with resting 50 and maximum 185, at 5:03 per km: average HR 152 gives **46**, and 146 gives **49**.

- **No score** for runs under 15 minutes, without heart rate, with effort below 50%, or with an average above the maximum entered.
- **Less reliable** for intervals (averages include recoveries), hills, heat and poor wrist readings. A line in Settings says so. It is an estimate, not a medical or laboratory value, and doesn't measure whether the coach's plan was followed.
- Calculated when shown, never saved. Changing either heart rate updates every run.
- The heart rates are saved with your other settings, on the server, so all your devices use them. Garmin data still stays on the device.

## What you'll see

A second switch under Week/Month, remembered on each device. It starts on Coach, so nothing changes until you use it.

```
12–18 December                      ‹ ›
3 of 5 left · 2 runs
About 48 km planned · 20.4 km run
[Week|Month]   [Coach|Garmin|Both]

Tue 14  Threshold                    ☐
        5 × 1 km at 4:35
Tue 14  ⌚ Morning run
        12.3 km · 1:02:10 · 5:03 per km · 152 bpm
        Performance 46
Wed 15  Rest
```

- **Before the first load:** Garmin and Both show a "Load all my runs" button. While loading: "Loading… back to March 2024". If interrupted, it becomes "Continue loading" and resumes where it stopped.
- **Older runs:** in Settings, "Import older runs" with short steps for exporting the activity list (CSV) from Garmin Connect's website, a km/miles choice, and a file picker. The calendar links to it after the first load. It then says, for example, "412 runs added, 96 other activities skipped". Importing again adds only what's new.
- **Each device** needs its own load and import, because runs aren't stored on the server.
- **Afterwards:** opening the app or tapping refresh checks only recent runs, and only if Garmin or Both is selected.
- **Heart rates:** Settings has resting and maximum heart rate fields. Until both are filled in, runs with heart rate say "Set your heart rates in Settings to see performance".
- **Week:** a run row shows everything we have, so it doesn't open anything. Runs have no tick.
- **Month:** each run adds its distance to the day in a separate color. The side panel shows the details.
- **Garmin only:** hides workouts, removed-workout notices and load. Races stay.
- **Going back:** the arrows reach your earliest loaded run. Weeks with no plan data don't say "Rest".
- **Notifications:** opening a plan change while on Garmin switches to Both, so the change is visible.

### Performance graph

A separate screen, opened from a "Performance" link next to "Races". It works offline, from the runs on the device.

```
‹ Performance
[3 months] [1 year] [All]    [‹] [›] [–] [+]
[✓] 6-week trend
Oct 2025 – Dec 2026 · 143 runs · 2 races

          City run        Half marathon
50 ┤         ┊  ·    · ·      ┊
   │     ·  ·┊    ·      ·    ┊ ·
45 ┤ ·    ·  ┊·     ·   ·  ·  ┊
   │   ·     ┊                ┊
40 ┤         ┊                ┊
   └──────┬───────┬───────┬──────
        Jan     Jun     Dec

Tue 14 Dec · Morning run
12.3 km · 1:02:10 · 152 bpm · Performance 46      [Open week]
```

- **Points:** one dot per scored run, placed by its real date, so breaks show as gaps. Each dot is that run's absolute score.
- **6-week trend line:** for each run, the median score of the runs in the six weeks up to and including it, joined as a line. The line breaks where those six weeks hold fewer than three runs. It is calculated from all runs, so zooming or panning never changes its values. The runs' own scores stay absolute.
- **Trend switch:** "6-week trend" shows or hides the line. It starts on, and the choice is remembered on each device.
- **Zoom in and out:** pinch on a phone, scroll the mouse wheel on a computer, or use – and +. Zooming keeps the date under the fingers or pointer in place. It starts on 1 year; "All" shows every run. The narrowest window is two weeks.
- **Pan to older or newer periods:** drag sideways, or use ‹ and › or the arrow keys. The zoom level stays the same. Panning reaches from the first run or race to today or the last upcoming race, whichever is later.
- **Races:** a vertical line on the date of every race in the app, past and upcoming, with its name. The primary race stands out. When names would overlap, only the lines stay, with the primary race's name shown first. Tap a line to see the race's name, date and distance. Lines move and scale with the graph.
- **Axes:** date labels change with the zoom (years, months, days). The score axis fits the visible runs and doesn't start at zero.
- **Details:** tap a dot, or the nearest one, to see the run. "Open week" shows it in the calendar, switching from Coach to Both if needed.
- **Empty states:** links to loading runs or setting heart rates, or "No scored runs in this period".

**Not included:** automatic ticks, matching runs to workouts, load from runs, laps or maps, runs in the calendar link, and a coach's view of several runners.

## Implementation

Work on a new branch `garmin-runs` from `main`, test-first.

1. **Design doc:** save this design as `docs/superpowers/specs/2026-12-26-garmin-runs-design.md`. Update the storage table in `2026-12-24-shared-app-design.md`.

2. **Shared type and helpers**
   - `src/shared/api.ts`: `Run { id, name, start, offset: number | null, meters, seconds, heartRate: number | null }`.
   - New `src/shared/runs.ts`: run date (Garmin's own offset if present, otherwise the plan's time zone), `runText`, run totals, and `mergeRuns(saved, fetched, from, to)`. Merging replaces the sub-x runs in the range, so a run deleted in Garmin disappears here too. Imported runs are kept apart and never replaced by it.
   - `combineRuns(subx, imported)`: the same run in both (local start within two minutes, similar distance) is shown once, using sub-x's version.
   - Reuse `formatDistance` and `formatPace` from `src/shared/format.ts`.

   - New `src/shared/performance.ts`: the score, its limits, and heart rate validation (resting 25–110, maximum 120–230, both or neither). Follow the pattern of `src/shared/load.ts`.

3. **Heart rate settings**
   - `src/worker/schema.ts`: add a new migration with `resting_heart_rate` and `max_heart_rate`. Never edit a released one.
   - `src/worker/routes.ts` (`PUT /api/settings`, `readPlan`), `Plan['settings']` in `api.ts`, and fields in `TrainingSettings.tsx`, as for the threshold pace. Null clears them. Plans saved by an older version have neither.

4. **Server: passes runs through, stores nothing**
   - `src/worker/subx/client.ts`: add `getSummaries`, sharing the error handling in `getWorkouts`.
   - New `src/worker/subx/activities.ts`: keep only types matching `/(^|_)RUN(NING)?$/` (road, trail, treadmill, track, virtual, ultra), remove duplicates, and return only the `Run` fields. If the answer holds more than one `runnerId` (a coach's login), reject it rather than mix people's runs.
   - `src/worker/routes.ts`: `GET /api/runs?from=&to=`. Check dates with `isDate`, allow at most 190 days, respect `paused()`, and use `pauseOnBotCheck`. Return `{ result, runs }`. Runs cause no database change.

5. **File import: new `src/shared/garminFile.ts`**, a pure function used only on the device
   - Read the CSV by its column names (type, date, title, distance, time, average heart rate), including quoted commas. Keep running types only, with the same meaning as the server's filter.
   - The file doesn't state its units, hence the km/miles choice. Track runs may be listed in meters; detect that by comparing distance and pace with time.
   - Reject unknown columns with a clear message, such as asking for an export with Garmin Connect set to English. Skip and count unreadable rows. A failed import changes nothing.

6. **Device: `src/app/store.ts`**
   - Save `runs-v1` as `{ runs, imported, loadedFrom, checkedTo, complete }`, and the switch position as `show-v1`.
   - `loadAllRuns()`: one request at a time, six months each, newest first, saving after every step. Stop after one year in a row without runs, or at 2010. Stop at once on an error or bot check and keep what was loaded.
   - `refreshRuns()`: from 14 days before `checkedTo` until today, called from `open()` and `refresh()`.
   - Remove the runs wherever the saved plan is removed: `leave()`, and the account change in `enter()`. Ignore answers that arrive after sign-out.

7. **Screens**
   - `Header.tsx`: the Coach/Garmin/Both switch, reusing the `.switch` style.
   - `Week.tsx`, `Month.tsx`: run rows and cells, totals, counts, how far back the arrows go, and the empty and loading states.
   - New `src/app/RunSettings.tsx`, shown in `Settings.tsx`: the import.
   - `App.tsx`: pass the choice down, handle notification links, and hide the workout pane on wide screens in Garmin mode.
   - `parts.tsx`, `style.css`: a watch icon and a run color for all three palettes, dark and light.

8. **Performance graph**
   - New `src/shared/timeline.ts`: pure functions for zooming around a date, moving, limits, axis marks, race label placement, the trend, and the nearest run or race.
   - New `src/app/Performance.tsx`: an SVG chart of runs and `plan.races`, without a chart library, using pointer events. Vertical page scrolling must still work on a phone.
   - `App.tsx`: a `performance` route like `races`, included in the scroll handling. `Header.tsx`: the link.
   - Accessibility: a text summary of the visible range, and buttons for everything that gestures do.

9. **Privacy page (`Privacy.tsx`), in the same change**
   - "Stored on our server": the resting and maximum heart rate you enter.
   - "Never stored" list: say "heart rate from Garmin", so it stays true.
   - Opening line and "Never stored" list: Garmin data is never stored *on our server*.
   - "Only on your device": your Garmin runs, if you load or import them. The file is read on the device and never sent. Runs are removed when you sign out.
   - "Passes through, but isn't kept": runs, on their way from sub-x to your device.

## Verification

- **Unit (`test/`):** run types kept and walks, rides and unknown types dropped; duplicates; missing heart rate or distance; dates near midnight; merging and deleted runs; invalid ranges; login, bot-check and malformed answers; a coach's login rejected. For the import: km, miles and track meters, quoted commas, Hebrew titles, other activities skipped, wrong file, importing twice, and runs in both sources shown once.
- **Performance (`test/performance.test.ts`):** the two worked examples, each no-score case, missing or invalid heart rates, and the setting saved, cleared and read back on a second device.
- **Graph:** unit tests for zoom, movement limits, axis marks, overlapping race names, trend values and gaps, and zero, one or many runs. Browser tests for the ranges, the trend switch (including after reopening the app), buttons, wheel, drag, pinch, past and upcoming race lines, long Hebrew race names, tapping a dot or race, and "Open week", on phone and desktop. Check that it stays smooth with 5,000 invented runs.
- **Browser (`e2e/screens.spec.ts`):** all three modes in week and month, phone and desktop; load, interrupt and resume; import, with no network request made; offline; switch remembered; sign-out removes runs. Review the screenshots in each palette.
- **Separation (`e2e/separation.spec.ts`):** add invented activities to `e2e/worker.ts`. Two runners never see each other's runs, and the server's database dump contains no run data after loading.
- **Checks:** the type check, unit and browser suites in `package.json`, then `scripts/check-public.sh`.
- **Live, before merging:** you sign in to a local copy and load your runs. Compare one week with Garmin Connect, and check what sub-x's public code can't confirm: the exact field names (time offset, heart rate), whether six-month requests are accepted, and that runs in both sources appear once. Also import your real export: its column names and units are from my knowledge of Garmin's format and unverified. If something differs, adjust the readers or the request size. No real data goes into the repository.

Then open a pull request. After the live check, merge locally with the no-reply address and push `main` only if `scripts/check-public.sh` passes, never through GitHub.

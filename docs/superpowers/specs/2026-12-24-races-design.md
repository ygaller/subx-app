# Races: a countdown to the main one, and race search

Status: approved 2026-12-24.

## Context

The app shows the coach's plan but not what it leads to. You want to add races, mark one as primary, and see
the weeks left in the week and month views. Adding a race should be a search, not typing, and every detail
must stay editable because race sites are sometimes wrong.

**Success:** you find a race, add it, make it primary, and see "9 weeks to" it on every device.
Names appear as the source writes them, so races from runpanel are in Hebrew until you edit them.

## Where race data comes from

Checked live on 2026-12-24. **Decided by the owner:** runpanel and RunDida, plus adding any race by hand.

| Source | Result | Use |
|---|---|---|
| **runpanel.co.il** | About 50 Israeli races with date, name, distances and usually the official link. Updated today. Its robots file allows search use | **Yes** |
| **RunDida** (found while checking) | Free JSON of 172 upcoming marathons, including Berlin, London, Paris, Tokyo and Valencia. Terms allow reuse with a credit link | **Yes**, for abroad |
| finishers.com | Its terms forbid automated collection and building a calendar from its data. Saving it offline is the same thing | No |
| worldsmarathons.com | Readable, but 8 of the 15 races I sampled show a past date (Tiberias: January 2025), and its terms claim ownership of the data | No |
| runrepeat.com | Shoe reviews. I found only articles about kids' and dog races, no race calendar | No |
| ahotu.com | Blocks automated reading. Has an official API, but only with credentials they issue | Later, if they grant access |
| RunSignup API | Free, no key, all distances. But 995 of the 1,000 upcoming races I sampled are in the US, and it has no Amsterdam | Not now. Worth adding if you race in the US |
| Let's Do This API | Can list events across its marketplace, but needs a key from an organizer's account | No, unless they give you a key |
| Eventrac API | Needs a key from them, and lists events one organizer at a time, so there is no general search | No |
| Wikidata | Open data, but almost no upcoming races: the newest marathon with a date is May 2026, and it has no Amsterdam 2027 | No |

**Your test, Amsterdam in October 2027: found.** RunDida lists it on Sunday 31 October 2027. The official site gives
the race weekend as 30 and 31 October, with the marathon on the Sunday.

As you suggested, the app saves its own JSON copy. It downloads each source again when someone opens the search
and the copy is over a day old. If a download fails, the last copy is used.

**Gap:** RunDida lists marathon events only, mostly in the US, UK and Japan. Smaller races abroad are typed in. For a
half marathon held with a listed marathon, pick that event and change the distance and, if needed, the date.

## What you'll see

**Week view**, above the workouts. Tapping it opens Races:
```
  9 weeks to מרתון תל אביב
  Fri 26 Feb · 42.2 km
```
**Month view:** the first day of each week shows "9 wk" on a phone and "9 weeks to go" on a computer. Race days
show a flag. Tapping one shows the race below the calendar, or beside it on a computer.

**Races screen**, opened from a "Races" link beside "Updated 2 min ago" in both views:
```
  < Races                       [Add race]
  PRIMARY   מרתון תל אביב       26 Feb 2027 · 42.2 km
            מרתון טבריה          8 Jan 2027 · 21 km
  Past races
```
**Add race** offers two ways, both always visible:
- **Search:** type part of a name, in Hebrew for races in Israel and in English for races abroad. Choosing a result
  fills in the form, and every field stays editable.
- **Enter it myself:** opens the same form empty. If a search finds nothing, this button carries over what you typed
  as the name. It also works when both race sites are down.

The form has name and date (required), distance and link (optional), and "Primary race".

## Rules

- Weeks are counted between calendar weeks, using your week-start setting. The race's own week says "Race week".
- The countdown is relative to the week shown, so next week says one less. It isn't shown for past weeks.
- At most one race is primary. Making another primary replaces it, and the form says which one it replaces.
- A primary race that has passed stops counting down and moves to Past races.
- Race days appear in the week list even without a workout. You can page ahead as far as your last race.
- Saved races work offline. Adding, editing and searching need a connection, like settings do today.
- Details are copied once. A later change at the source doesn't alter your race, as you chose.
- **Not included:** races in the calendar link, goal times, results, and alerts about races.

## Approaches for the search data

1. **Shared copy on our server, refreshed daily (chosen):** each site gets about one request a day, however many
   runners there are, and the search still works when a site is down.
2. **Ask the sites on every search:** always current, but slower, and it tells them what you search for.
3. **JSON file in the repo:** simplest, but it needs a release to refresh and republishes others' data on GitHub.

## Build

**Base:** `main` at `920c206`, which now contains the shared app (synced with the remote on 2026-12-24). Another
branch, `simpler-privacy` (PR #13), is open and checked out in this folder. So the work happens in a separate worktree
on a new `races` branch, started from the latest `origin/main`. PR #13 only removes a section of the privacy page.
Races add one list item elsewhere on it, so either can be merged first.

First step: commit this design to `docs/superpowers/specs/2026-12-24-races-design.md`. Publishing the app stays a
separate step that needs your go-ahead.

Each step starts with a failing test.

1. **Storage and routes**
   - `src/worker/schema.ts`: a second entry in `MIGRATIONS`, never an edit to the first. Existing runners get
     it the next time their data is opened. Table `races` (`id`, `name`, `date`,
     `distance`, `url`, `is_primary`) with a unique partial index that allows only one primary.
   - `src/shared/api.ts`: `Race`, and `races: Race[]` in `Plan`. `readPlan` in `src/worker/routes.ts` returns all races.
   - `PUT /api/races/:id` creates or edits, with the id made on the device so a retry can't add it twice.
     `DELETE /api/races/:id` removes. Both follow the existing `/api/settings` pattern. Swapping the primary is one
     `DB.batch`. Checks: real date, name length, at most 100 races, and only `https` links.
2. **Race sources**
   - `src/worker/races/runpanel.ts` reads the page through the site's public WordPress JSON (`posts?slug=run-races-list`):
     one race per paragraph, starting with `dd/mm/yy`. It skips promotions and repeats.
   - `src/worker/races/rundida.ts` reads `api/marathons.json`, removes the year and date from names, and takes the
     local date.
   - `src/worker/directory.ts` keeps one copy per source, following `signInKey()`. A result with suspiciously few races
     counts as a failure and keeps the old copy. After a failure it waits an hour. Requests carry no runner details.
   - `GET /api/race-search` returns the combined upcoming list and the date of each copy. The device filters it, so
     what you type never leaves it. `AppEnv` gets a `raceList()` function, passed in by
     `src/worker/runner.ts` like `pushKey()`, with a stand-in in `test/db.ts`.
3. **Countdown logic:** new `src/shared/races.ts` (weeks left, label, next primary race), using `weekStart` from `dates.ts`.
4. **Screens**
   - New `src/app/Races.tsx` with the list, search and form. It reuses the `dialog`, `.field` and `.btn` styles.
   - `Header.tsx` (Races link), `Week.tsx` (countdown, race rows, paging limit), `Month.tsx` (countdown, flag, race
     panel, paging limit), `App.tsx` (`races` route), `parts.tsx` (flag icon), `store.ts` (save, delete and search,
     like `saveSettings`), `style.css`.
   - Plans already saved on a device have no `races`, so `store.ts` treats a missing list as empty.
   - The background check (`sw.ts`, `check.ts`) and its notifications stay as they are.
   - The search credits both sources with links.
5. **Privacy page:** add "Races you add" to what is stored on our server.

## Verification

- **Unit tests:** both parsers on invented samples (Hebrew names, no link, two-digit years, no distance, changed layout),
  weeks left for Sunday and Monday starts and across a year end, one primary only, invalid input, and a failed download
  keeping the old copy.
- **Browser tests**, phone and computer, dark and light: add from search, add by hand (also after an empty search and
  when the race lists can't be loaded), edit, change the primary, delete,
  a race day without a workout, race week, and no sideways scrolling. Update `e2e/plan.ts`, and add stand-ins for both
  sites in `e2e/worker.ts`, before the part that expects a sign-in token.
- **Separation tests:** add the new routes to `ROUTES`, check that one runner can't read, change or delete
  another's races, and that deleting your data also deletes your races.
- **Speed:** run `npm run typecheck` and `npm test` at the same time, then `npm run e2e` with its existing parallel
  workers. The browser tests use a fixed port, so they must not overlap with the other session's run.
- **Real data:** run both parsers once on the live sites and compare the number of races and several dates with the pages.
  Searching "amsterdam" must give 31 October 2027, and "טבריה" must give 8 January 2027.
- **Look:** I send you screenshots of the week, month and Races screens before anything is merged.
- **Merging:** after your approval, locally with the no-reply address and after `scripts/check-public.sh`, never with
  GitHub's merge button, which would publish your email.

## Still open

- Not yet tested: whether both sites answer Cloudflare's servers as they answered this computer. Checked at the first
  deploy. If one refuses, its races are typed in, and the app doesn't try to get around the block.
- Ask runpanel for permission before inviting other runners. Its robots file allows search use, but I found no
  explicit terms for reuse in an app.

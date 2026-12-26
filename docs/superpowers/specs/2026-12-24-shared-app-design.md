# One shared app, signed in with sub-x

Status: approved 2026-12-24. Replaces the one-copy-per-person part of the 2026-12-23 design.

## Why

Trainees of the same coach should be able to use the app by opening a link and signing in, and find their
plan, ticks and moved days on every device. The owner uses the same app as everyone else, and must not hold
anyone's password or access to their sub-x account.

**Success:** a runner signs in on a phone and a computer with only their sub-x login, and a tick on one shows
on the other.

**Failure, even if it works:** one runner can ever see another's data, or the server keeps something that
could be used to sign in to sub-x.

## Decided by the owner

- One app for everyone, the owner included. No separate versions.
- Plan, ticks and moved days transfer across devices.
- Storing training plan information is fine. Information from third parties such as Garmin is not stored.
- The sign-in screen says that the app doesn't store the password and that it goes directly to sub-x.

## Approaches

| | Sync across devices | What a leak of the server would reveal |
|---|---|---|
| Data only on the device | No | Nothing. Rejected: work doesn't transfer |
| One database for all runners | Yes | A missing filter in one query could show another runner's data |
| **One small database per runner** (chosen) | Yes | Plans and ticks, but no names, emails, passwords or sub-x access |

## What is stored where

| Stored on the server, per runner | Only on the runner's devices | Never stored |
|---|---|---|
| Workouts, coach's notes, and changes | The token that keeps them signed in | Password |
| Ticks, moved days, settings | A copy of the plan for offline use | Email, phone number, sub-x profile |
| When a workout was sent to the watch | Garmin runs, if loaded or imported (added 2026-12-26) | |
| Resting and maximum heart rate the runner enters (added 2026-12-26) | | |
| Calendar link, notification address if turned on | | |

The runner is known to the server only by a scrambled form of their sub-x account number.

Coach's notes are free text and could mention an injury, which is health information. They are part of the
plan, so they are stored, but the privacy page must say so.

## Sign-in

The browser sends the email and password straight to the sign-in service sub-x uses, which is run by Google.
It returns a one-hour token and a renewal token. The renewal token stays on the device, goes only to Google,
and stops working when the runner changes their password. Each request to our server carries the one-hour
token. The server checks Google's signature, uses the token for sub-x, and forgets it.

Sign-in screen text:

> **Sign in with your sub-x account**
> Your password goes directly to sub-x's sign-in service, run by Google. This app never stores it.
>
> This is an unofficial app. *What this app stores*

The last words link to the privacy page. The app key disappears.

## Keeping runners apart

- Each runner has a separate database (a Cloudflare Durable Object). No query can span two runners.
- Which one to open comes only from the verified token. The server never accepts a runner's id in a request.
- The server reaches only the sub-x requests it needs, and drops profile details from the answers.
- Answers are private and not cacheable. Logging is off. Errors never contain tokens or plan content.
- The page runs only its own scripts and connects only to itself and Google's sign-in service.
- Tests use two invented runners at once on every route, with expired, altered and swapped tokens.
- Settings has **Delete my data**. Data unused for six months is deleted automatically.

## What changes for features

- **Same as today:** week, month, changes, moving days, ticks, offline use, Send to Garmin, palettes.
- **Checking for changes:** when the app opens, when it returns to the front, and on refresh. The server can't
  check while the app is closed, because it no longer has a way to sign in as the runner.
- **Alerts:** the phone checks several times a day, as described below.
- **Calendar link:** still works, and shows the plan as of the last time the app checked.
- **Garmin runs in the calendar:** see `2026-12-26-garmin-runs-design.md`.
- **Matching Garmin runs (planned):** runs are read from sub-x when the workout is opened, shown, and not stored
  on the server. Only the tick is saved. The match is worked out again each time.

## Alerts while the app is closed

The owner chose checks made by the phone itself, more often than once a day. The approved frequency is every
three hours: 07:00, 10:00, 13:00, 16:00 and 19:00, in the runner's time zone. Settings offers once a day, every
three hours, or hourly between 07:00 and 21:00.

- At each time the server sends the phone an empty wake-up message. The phone renews its own session, checks
  sub-x through our server, and compares the plan. The server never holds the renewal token.
- Only news leaves a notification (changed after the owner found the "no changes" ones a nuisance):
  - **During a check:** a silent "Checking your plan", because browsers want every wake-up to show a notification.
  - **Nothing changed:** it is removed. Chrome allows a limited number of wake-ups that leave nothing on screen,
    and may then show a general notification of its own. Apple doesn't say whether removing it is accepted, so
    this is untested on iPhone.
  - **Something changed:** sound or vibration, with what changed, and at the first check of the day also today's
    workout. It stays until the runner opens or dismisses it.
- No wake-ups at night. A change made overnight is found at 07:00.
- If the phone is off, offline or saving battery, the check happens late. If sub-x doesn't answer, the
  next check tries again without a notification. The app shows when it last reached sub-x.
- Wake-ups are spread over several minutes, so that runners don't all reach sub-x at once.

Rejected: hourly checks by the server. It would have to keep each runner's renewal token, and whoever obtained
that and its key could act as the runner in sub-x.

## Moving the owner's existing data

The app stays at the same address. The owner signs in with sub-x on a device that is still unlocked with the app
key, and the ticks, moved days and settings are copied to the new storage once. After checking them, the stored
sub-x email, password, app key and old database are deleted. Alerts must be turned on again, and the calendar
link must be replaced.

## What remains the owner's responsibility

- The owner runs a service holding other people's training plans, and could technically read them in Cloudflare.
  Storing less lowers the risk but doesn't remove it. Get legal advice before opening it beyond a small group.
- People type their password into a page the owner controls. The Cloudflare and GitHub accounts need two-step
  verification.
- A privacy page says what is stored, who runs the app, how to delete everything, and that it is unofficial.
- **Sub-x's agreement comes before inviting anyone.** The API is undocumented, all traffic comes from one app,
  and people would enter their sub-x password on another site.

## Steps

1. **Permission:** the coach or owner asks sub-x. Building for the owner's own use doesn't depend on it.
2. **Prove it:** a small page where the owner signs in with their own login, sees one week, renews the session
   and signs out. Confirms that neither the password nor the renewal token reaches our server. It also sends
   test wake-ups to the owner's locked phone, to see whether the check runs and the silent notification works.
3. **Mockups:** sign-in, privacy page, changed settings. Stop for approval.
4. **Build:** storage per runner, sign-in, separation tests, then the alerts.
5. **Security review** of the finished code.
6. **Move the owner** and delete the stored password.
7. **Trial** with the coach and two or three trainees, after sub-x agrees.

## Checked so far (2026-12-24)

- Sub-x's sign-in service accepts sign-in and renewal requests sent from another website (tested without a login).
- Not yet tested: a real sign-in from the browser, and how long a session lasts in practice.
- Not yet tested: whether a sleeping Android phone completes a check, especially when sub-x starts slowly.
- Unknown: whether sub-x's bot protection reacts to many runners arriving from one app.

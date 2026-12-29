# Using the app without sub-x

Status: approved 2026-12-29. Part one is built. Part two, adding an account to existing data, is not.

## Why

Runners without a sub-x account should be able to see their Garmin runs in the calendar and on the performance screen.

## Decisions

- The first screen offers signing in with sub-x or using a Garmin file. Without an account, everything stays on the device and no request is sent to our server.
- Without an account there is no plan, alerts, calendar link, threshold pace or race search. Races are entered by hand.
- **Backup:** one file with runs, chosen types, races and heart rates. It moves data between devices. Restoring adds to what is there. With an account, it restores only runs and types.
- **The browser** is asked to keep the data. iPhone users are told to install the app first, because Safari clears sites that aren't visited and the installed app doesn't share its data.
- **Signing out** asks whether the runs stay. A session that ends by itself, or an account whose data was deleted elsewhere, never removes them.
- Runs that stayed come back for the same account. Another account can't sign in until they are removed, so two runners' data never mixes.
- Until part two, data without an account can't be connected to one. Settings says so.

## Part two

Adding an account keeps the local copy until everything has reached the account, so it can be repeated safely. It says beforehand that races and heart rates will be stored on the server.

## Approaches

- **Everything on the device (chosen):** the server stores nothing new, and no new sign-in is needed.
- **Our own accounts:** would sync, but the owner would hold other people's sign-ins and running data.

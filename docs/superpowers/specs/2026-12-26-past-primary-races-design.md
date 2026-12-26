# Past primary races

**Why:** the race history should show which races were main goals. Today only one race in total can be primary, so
choosing the next one silently removes the mark from the last.

## Rules

- Any number of past races can be primary. They show the Primary tag in Past races and "Primary race" in the month view.
- At most one upcoming race is primary. A race today is upcoming. "Today" follows the runner's time zone.
- Saving an upcoming race as primary replaces the other upcoming one only. That includes moving a past primary race
  to a future date. The form says which race is replaced.
- A primary race keeps its mark once it is over.
- Form: a new race with a past date starts unticked. The text says "Past races can be primary too. The app counts down
  only to upcoming ones."
- Search still covers upcoming races only, and says to enter past races yourself.
- The countdown doesn't change. Marks that were already replaced can't be recovered.

This replaces "At most one race is primary" in `2026-12-24-races-design.md`.

## Approaches

1. **The server applies the rule on save (chosen):** drop the unique index. An index can't express "upcoming", because
   that changes every day.
2. **A separate "was primary" mark:** keeps the index, but something must convert races as their dates pass.

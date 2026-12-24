# Load score, weekly load and weekly kilometers

## Context

The app shows what each workout contains, but not how hard it is or how much the week adds up to. You want a load score per workout based on your threshold pace, plus weekly totals for load and kilometers.

## Decisions

**Yours**
- Threshold pace is set in Settings as mm:ss per km.
- Segment load = (threshold pace / running pace)² × hours × 10, so faster running scores higher. One hour at threshold = 10. Repeats count every time.
- "Easy" steps use a fixed share of threshold speed: 70%.
- Weekly load and kilometers cover all sessions of the week, ticked or not.

**My calls (correct any of them)**
- Scores show one decimal, e.g. `Load 6.3`. Weekly load adds the unrounded scores.
- Other steps without a pace:

| Step | Treated as |
|---|---|
| Heart rate zones 1 / 2 / 3 / 4 / 5 | 70 / 77 / 87 / 100 / 108% of threshold speed |
| No target, or one the app can't read | Easy (70%) |
| Rest | 0 |
| "Until lap press" | 1 km, as the app already assumes for distance |
| Unknown length | 0 |

- Kilometers keep the app's existing estimate, so distances shown today don't change. Timed easy steps therefore use base pace + 1:00 for kilometers and 70% of threshold speed for load.
- Without a threshold pace, each workout says "Set threshold pace in Settings to see load" where its load would be. The week still shows its kilometers.
- "Disable" next to the threshold pace hides both the load and that text, on all the runner's devices. The pace is kept for turning load back on.
- The setting is stored on the server with the other settings, so phone and Mac agree. The Privacy page already covers "settings".
- A week is the coach's week, as in the week view (`inWeek`). Races aren't counted because they aren't sessions.

## What you'll see

```
20–26 December
4 of 5 left
Load 34.2 · About 54 km          <- new; just the km without a threshold

Wed 23  Threshold
        5 × 1 km at 4:30
        ▂▆▂▆▂▆▂
        Load 6.3                 <- new, in each row
```

- The open workout and the month's selected-day panel also show the load, next to "About 9 km in total".
- Settings gets a **Training** group: "Threshold pace", placeholder `4:30`, "min per km".

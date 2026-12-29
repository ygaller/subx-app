# Types of runs

Colors each run on the performance graph by its type, so that runs can be compared with others of their kind.

## Decisions

- **Six types:** recovery, zone 2, tempo, intervals, long run and race.
- **What decides, in this order:** the runner's own choice, a race in their list, the workout planned for that day, the run's name, and then its numbers.
- **Choosing types** filters the dots and the 6-week trend. Weekly and monthly distance and the histogram always count every run.
- **Correcting:** the selected run has a menu with its type, and says what decided it. Choosing the type that the app found takes the correction back.
- Corrections stay on the device, like the runs. Signing out or deleting the data removes them. A session that ends by itself doesn't.

## The numbers

Each run is compared with the runner's own runs of the 90 days before it, so the rules follow changes in fitness and suit every runner.

| Type | Rule |
|---|---|
| Long run | At least 15 km, and 1.9 times the usual distance |
| Tempo or intervals | More than 4% faster than usual, with a highest heart rate above 88% of the year's. A large gap between the average and the highest means intervals |
| Recovery | Speed as a share of the usual × effort as a share of the heart rate range is below 0.59 |
| Zone 2 | Everything else |

Speed × effort separates recovery from zone 2 better than pace or heart rate alone. Speed ÷ effort, as in the performance score, doesn't separate them at all.

The highest heart rate comes from sub-x if it sends it (`maxHeartRateInBeatsPerMinute`, not confirmed) or from an imported Garmin file. Without it, all fast runs count as tempo unless something else tells.

## Approaches

- **Rules (chosen):** can be read, explained on the screen and used for every runner.
- **A trained model:** no better in tests, and it would learn one runner's habits.
- **Four types (easy, hard, long, race):** right more often, but without the detail that was asked for.
- **Laps:** they tell intervals best, but only the exported file has them for all runs.

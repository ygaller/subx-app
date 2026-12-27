import type { FoundRace, Plan, PlanWorkout, RaceList, Run } from '../src/shared/api.ts';
import { addDays, localDate, weekStart } from '../src/shared/dates.ts';
import type { Duration, Repeat, Step, Target } from '../src/shared/plan.ts';

// Invented workouts, placed in the week of `NOW`.
export const TIME_ZONE = 'Asia/Jerusalem';
/** The time in the tests' browser: a Saturday, so that the week's runs are in the past, in a week that lies in one month. */
export const NOW = Date.parse('2026-12-26T12:00:00+02:00');
export const sunday = weekStart(localDate(new Date(NOW), TIME_ZONE), 0);

const km = (n: number): Duration => ({ type: 'distance', meters: n * 1000 });
const min = (n: number): Duration => ({ type: 'time', seconds: n * 60 });
const pace = (s: number): Target => ({ type: 'pace', secPerKm: s, offset: s - 330 });
const easy: Target = { type: 'easy' };
const step = (duration: Duration, target: Target = easy, intensity = 'INTERVAL'): Step => ({ kind: 'step', intensity, duration, target, note: '' });
const rest = (d: Duration, t: Target = easy) => step(d, t, 'RECOVERY');
const repeat = (times: number, ...steps: Step[]): Repeat => ({ kind: 'repeat', times, steps });
const warm = step(min(15), easy, 'WARMUP');
const cool = step(km(1.5), easy, 'COOLDOWN');
const w = (key: string, day: number, name: string, steps: PlanWorkout['steps'], over: Partial<PlanWorkout> = {}): PlanWorkout =>
  ({ key, date: addDays(sunday, day), name, notes: '', steps, done: false, movedTo: null, change: null, garmin: null, ...over });

const threshold = (times: number, seconds: number) => [warm, repeat(times, step(km(1), pace(seconds)), rest(min(2))), step({ type: 'open' }, easy, 'COOLDOWN')];

export const plan: Plan = {
  workouts: [
    w('old', -70, 'Autumn', [step(km(9))]),
    w('last', -4, 'Easy', [step(km(7))], { done: true }),
    w('easy', 0, 'ריצה קלה', [step(km(8))], { done: true, notes: 'דופק נמוך, בלי לרדוף אחרי הקצב.' }),
    w('blocks', 1, '2/1', [warm, repeat(2, step(km(2), pace(325)), rest(km(0.5), pace(390))), repeat(3, step(km(1), pace(310)), rest(km(0.5))), cool]),
    w('threshold', 3, 'Threshold', threshold(5, 275), {
      notes: 'לשמור על קצב אחיד של 4:35 בכל 5 החזרות!\n\nאם הדופק מעל 172, לעבור ל-4:40 ולסיים 4×1 km בלבד.\nShoes: the light pair is fine.',
      change: { at: NOW - 3_600_000, before: { date: addDays(sunday, 3), name: 'Threshold', notes: '', steps: threshold(4, 280) } },
    }),
    w('zone', 4, 'Zones', [step(min(40), { type: 'zone', zone: 3 })]),
    w('long', 6, 'שבת ארוכה', [step(km(5), pace(380)), step(km(5), pace(365)), step(km(6), pace(345))]),
  ],
  removed: [{ key: 'gone', at: NOW - 60_000, date: addDays(sunday, 5), name: 'Hills' }],
  races: [],
  sync: { lastSuccess: NOW - 120_000, error: null, errorSince: null },
  trackedFrom: addDays(sunday, -7),
  settings: { timeZone: TIME_ZONE, weekStart: 0, checks: '3', thresholdPace: 270, loadOff: false, restingHeartRate: 50, maxHeartRate: 185 },
};

export const primaryDate = addDays(sunday, 9 * 7 + 5);
/** The same plan with a primary race in nine weeks, one on a rest day this week, one next week and a primary one long ago. */
export const raced: Plan = {
  ...plan,
  races: [
    { id: 'race-past', name: 'Old race', date: addDays(sunday, -30), distance: 10, url: null, primary: true },
    { id: 'race-rest', name: 'City run', date: addDays(sunday, 2), distance: 5, url: null, primary: false },
    { id: 'race-next', name: 'חצי מרתון הדגמה', date: addDays(sunday, 9), distance: 21.1, url: null, primary: false },
    { id: 'race-main', name: 'מרתון הדגמה', date: primaryDate, distance: 42.2, url: 'https://race.example.com/', primary: true },
  ],
};
const found = (name: string, days: number, over: Partial<FoundRace> = {}): FoundRace =>
  ({ name, date: addDays(sunday, days), distances: [], url: null, city: '', country: 'IL', source: 'runpanel', ...over });
export const raceList: RaceList = {
  races: [
    found('מרתון החוף', 40, { distances: [5, 10, 21.1, 42.2], url: 'https://coast.example.com/' }),
    found('מרתון ישן', -20),
    found('Invented City Marathon', 300, { distances: [42.2], city: 'Amsterdam', country: 'NL', url: 'https://rundida.com/marathon/invented/', source: 'rundida' }),
    ...Array.from({ length: 40 }, (_, i) => found(`Town ${i + 1} Marathon`, 60 + i, { distances: [42.2], city: 'Town', country: 'US', source: 'rundida' })),
  ],
  updated: { runpanel: NOW, rundida: NOW },
};

const DAY = 86_400;
const morning = (days: number) => Date.parse(`${addDays(sunday, days)}T06:30:00Z`) / 1000;
/** Local times written as UTC with no difference, on days counted from this week's Sunday. */
export const run = (id: string, days: number, meters: number, secPerKm: number, heartRate: number | null, over: Partial<Run> = {}): Run =>
  ({ id, name: `Run ${id}`, start: morning(days), offset: 0, meters, seconds: Math.round((meters / 1000) * secPerKm), heartRate, ...over });
/** This week: one on the day of an easy run, two on a rest day. Then two years, about every fourth day. */
export const runs: Run[] = [
  run('sunday', 0, 8120, 340, 141, { name: 'ריצת בוקר' }), run('rest-one', 2, 12_310, 303, 152, { name: 'Morning run' }), run('rest-two', 2, 3000, 420, null, { start: morning(2) + DAY / 2 }),
  ...Array.from({ length: 170 }, (_, i) => run(`past-${i}`, -3 - i * 4, 8000 + ((i * 37) % 9) * 1000, 300 + ((i * 53) % 40) + i / 6, 145 + ((i * 29) % 14))),
];

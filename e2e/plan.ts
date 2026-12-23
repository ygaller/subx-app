import type { Plan, PlanWorkout } from '../src/shared/api.ts';
import { addDays, localDate, weekStart } from '../src/shared/dates.ts';
import type { Duration, Repeat, Step, Target } from '../src/shared/plan.ts';

// Invented workouts, placed in the current week.
export const TIME_ZONE = 'Asia/Jerusalem';
export const APP_KEY = 'invented-e2e-key-0123456789';
export const sunday = weekStart(localDate(new Date(), TIME_ZONE), 0);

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
      change: { at: Date.now() - 3_600_000, before: { date: addDays(sunday, 3), name: 'Threshold', notes: '', steps: threshold(4, 280) } },
    }),
    w('zone', 4, 'Zones', [step(min(40), { type: 'zone', zone: 3 })]),
    w('long', 6, 'שבת ארוכה', [step(km(5), pace(380)), step(km(5), pace(365)), step(km(6), pace(345))]),
  ],
  removed: [{ key: 'gone', at: Date.now() - 60_000, date: addDays(sunday, 5), name: 'Hills' }],
  sync: { lastSuccess: Date.now() - 120_000, error: null, errorSince: null },
  trackedFrom: addDays(sunday, -7),
  settings: { timeZone: TIME_ZONE, weekStart: 0, quietFrom: '22:00', quietTo: '07:00' },
};

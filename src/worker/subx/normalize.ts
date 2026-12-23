import { workoutDate } from '../../shared/dates.ts';
import type { Duration, Repeat, Step, Target, Workout } from '../../shared/plan.ts';
import { SubxError } from './client.ts';

type Raw = Record<string, unknown>;

const malformed = (what: string) => new SubxError('malformed', `Unexpected plan format: ${what}`);
const isRaw = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const raw = (...parts: unknown[]) => parts.filter((p) => p != null && p !== '').join(' ');

/** sub-x sends numbers either as numbers or as strings. */
function num(v: unknown): number | null {
  if (typeof v !== 'number' && (typeof v !== 'string' || v.trim() === '')) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function duration(s: Raw): Duration {
  if (s.durationType === 'OPEN') return { type: 'open' };
  const n = num(s.durationValue);
  if (n !== null) {
    if (s.durationValueType === 'KILOMETER') return { type: 'distance', meters: Math.round(n * 1000) };
    if (s.durationValueType === 'METER') return { type: 'distance', meters: n };
    if (s.durationValueType === 'MINUTE') return { type: 'time', seconds: Math.round(n * 60) };
  }
  return { type: 'unknown', raw: raw(s.durationValue, s.durationValueType) };
}

function target(s: Raw): Target {
  // The target wins over runnerPace: some easy cool-downs carry a leftover numeric pace.
  if (s.targetValue === 'EASY') return { type: 'easy' };
  if (s.targetValue === 'REST') return { type: 'rest' };
  const value = num(s.targetValue);
  if (s.targetType === 'HEART_RATE' && value !== null) return { type: 'zone', zone: value };
  if (s.targetType === 'PACE') {
    const pace = num(s.runnerPace);
    if (pace !== null) return { type: 'pace', secPerKm: pace, offset: value };
    return { type: 'unknown', raw: raw(s.targetValue) };
  }
  if (s.targetType == null || s.targetType === 'OPEN') return { type: 'none' };
  return { type: 'unknown', raw: raw(s.targetType, s.targetValue) };
}

function step(s: unknown): Step {
  if (!isRaw(s)) throw malformed('step');
  return { kind: 'step', intensity: text(s.intensity), duration: duration(s), target: target(s), note: text(s.description) };
}

function stepOrRepeat(s: unknown): Step | Repeat {
  if (!isRaw(s) || s.type !== 'WorkoutRepeatStep') return step(s);
  if (!Array.isArray(s.steps)) throw malformed('repeat');
  return { kind: 'repeat', times: num(s.repeatValue) ?? 1, steps: s.steps.map(step) };
}

export function normalizeWorkouts(body: unknown): Workout[] {
  if (!isRaw(body) || body.success !== true || !Array.isArray(body.value)) throw malformed('response');
  return body.value.map((record: unknown) => {
    if (!isRaw(record) || typeof record._id !== 'string' || typeof record.dateObject !== 'string') throw malformed('record');
    if (Number.isNaN(Date.parse(record.dateObject))) throw malformed('date');
    const w = record.workout;
    if (!isRaw(w) || !Array.isArray(w.steps)) throw malformed('workout');
    return {
      id: record._id,
      date: workoutDate(record.dateObject),
      name: text(w.workoutName),
      notes: text(w.workoutNotes),
      steps: w.steps.map(stepOrRepeat),
    };
  });
}

/** One workout both as sub-x sent it and in this app's form. */
export function findRecord(body: unknown, id: string): { record: unknown; workout: Workout } | null {
  const workout = normalizeWorkouts(body).find((w) => w.id === id);
  const record = (body as { value: { _id: string }[] }).value.find((r) => r._id === id);
  return workout && record ? { record, workout } : null;
}

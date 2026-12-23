export type Duration =
  | { type: 'distance'; meters: number }
  | { type: 'time'; seconds: number }
  | { type: 'open' }
  | { type: 'unknown'; raw: string };

export type Target =
  | { type: 'easy' }
  | { type: 'rest' }
  | { type: 'pace'; secPerKm: number; offset: number | null }
  | { type: 'zone'; zone: number }
  | { type: 'none' }
  | { type: 'unknown'; raw: string };

export interface Step {
  kind: 'step';
  intensity: string;
  duration: Duration;
  target: Target;
  note: string;
}

export interface Repeat {
  kind: 'repeat';
  times: number;
  steps: Step[];
}

export interface WorkoutContent {
  name: string;
  notes: string;
  steps: (Step | Repeat)[];
}

export interface Workout extends WorkoutContent {
  id: string;
  /** Calendar date in the athlete's time zone, YYYY-MM-DD. */
  date: string;
}

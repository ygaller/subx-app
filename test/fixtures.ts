// Invented workouts in sub-x's real format.
export const rawStep = (over: Record<string, unknown> = {}) => ({
  type: 'WorkoutStep', stepOrder: 1, intensity: 'INTERVAL', description: null,
  durationType: 'DISTANCE', durationValue: '5', durationValueType: 'KILOMETER',
  targetType: 'PACE', targetValue: 'EASY', runnerPace: 'EASY', name: 'Workout Step', ...over,
});

export const rawRepeat = (times: unknown, steps: unknown[]) => ({
  type: 'WorkoutRepeatStep', stepOrder: null, repeatType: 'REPEAT_UNTIL_STEPS_CMPLT', repeatValue: times, steps,
});

export const rawWorkout = (id: string, dateObject: string, over: Record<string, unknown> = {}) => ({
  _id: id, runnerId: 'runner', trainerUserId: 'coach', dateObject, __v: 0,
  workout: { description: null, sport: 'RUNNING', workoutName: 'Easy', workoutNotes: '', steps: [rawStep()], ...over },
});

export const envelope = (value: unknown) => ({
  message: 'ok', status: 200, success: true, severity: 'success', hasValue: true, value,
});

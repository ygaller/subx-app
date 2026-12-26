import { type FormEvent, useState } from 'react';
import type { Plan } from '../shared/api.ts';
import { areHeartRates } from '../shared/performance.ts';
import { saveSettings } from './store.ts';

const parse = (text: string) => (text.trim() ? Number(text) : null);

export function HeartSettings({ plan }: { plan: Plan }) {
  const { restingHeartRate, maxHeartRate } = plan.settings;
  // Null until edited, so values saved on another device show up here.
  const [draft, setDraft] = useState<{ resting: string; max: string } | null>(null);
  const [problem, setProblem] = useState('');
  const shown = draft ?? { resting: String(restingHeartRate ?? ''), max: String(maxHeartRate ?? '') };
  const set = (change: Partial<typeof shown>) => { setDraft({ ...shown, ...change }); setProblem(''); };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const [resting, max] = [parse(shown.resting), parse(shown.max)];
    if (!areHeartRates(resting, max)) return setProblem('Enter both: resting between 25 and 110, and maximum between 120 and 230. Or leave both empty.');
    if (await saveSettings({ restingHeartRate: resting, maxHeartRate: max }, resting ? 'Heart rates saved' : 'Heart rates removed')) setDraft(null);
  };
  const field = (id: 'resting' | 'max', label: string) => (
    <label>{label}<input inputMode="numeric" autoComplete="off" maxLength={3} aria-describedby="heart-problem" value={shown[id]} onChange={(e) => set({ [id]: e.target.value })} /></label>
  );
  return (
    <form className="field" id="heart" onSubmit={(e) => void submit(e)}>
      <div>
        <strong>Heart rates</strong>
        <p>Used to work out the performance of each Garmin run: how fast you ran for how hard your heart worked. It’s an estimate of your VO2max, so higher is better. It’s less reliable for intervals, hills, heat, or when the watch reads your pulse badly.</p>
      </div>
      <div className="rates">{field('resting', 'Resting')}{field('max', 'Maximum')}<button className="btn" disabled={!draft}>Save heart rates</button></div>
      <p id="heart-problem" className="error" role="alert">{problem}</p>
    </form>
  );
}

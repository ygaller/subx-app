import { type FormEvent, useState } from 'react';
import type { Plan } from '../shared/api.ts';
import { formatPace } from '../shared/format.ts';
import { parsePace } from '../shared/load.ts';
import { saveSettings } from './store.ts';

export function TrainingSettings({ plan }: { plan: Plan }) {
  const saved = plan.settings.thresholdPace ?? null;
  const off = plan.settings.loadOff ?? false;
  // Null until edited, so a value saved on another device shows up here.
  const [draft, setDraft] = useState<string | null>(null);
  const [problem, setProblem] = useState('');

  const save = async () => {
    if (draft === null) return;
    const pace = parsePace(draft);
    if (draft.trim() && pace === null) return setProblem('Enter minutes and seconds between 2:00 and 15:00, such as 4:30.');
    if (pace === saved || await saveSettings({ thresholdPace: pace }, pace ? 'Threshold pace saved' : 'Threshold pace removed')) {
      setDraft((now) => (now === draft ? null : now));
    }
  };
  const turn = async (off: boolean) => {
    // Something half-typed must not stay behind in a field that can't be used.
    if (problem) { setDraft(null); setProblem(''); }
    await saveSettings({ loadOff: off }, off ? 'Load is off' : 'Load is on');
  };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // Leaving the field saves it.
    e.currentTarget.querySelector('input')!.blur();
  };
  return (
    <>
      <h2 className="group">Training</h2>
      <form className="field" onSubmit={submit}>
        <div>
          <label htmlFor="threshold">Threshold pace</label>
          <p id="threshold-help">The pace you could race at for about an hour. It’s used to work out the load of each workout: one hour at this pace is 10. If you’re not interested in load, choose Disable.</p>
        </div>
        <span className="pace">
          <input id="threshold" type="text" autoComplete="off" maxLength={5} disabled={off} placeholder="4:30" aria-describedby="threshold-help threshold-problem" aria-invalid={Boolean(problem)}
            value={draft ?? (saved ? formatPace(saved) : '')} onChange={(e) => { setDraft(e.target.value); setProblem(''); }} onBlur={() => void save()} />
          min per km
        </span>
        <label className="check"><input type="checkbox" aria-label="Disable load" checked={off} onChange={(e) => void turn(e.target.checked)} />Disable</label>
        <p id="threshold-problem" className="error" role="alert">{problem}</p>
      </form>
    </>
  );
}

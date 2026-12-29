import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { FoundRace, Plan, Race, RaceList } from '../shared/api.ts';
import { raceDate } from '../shared/format.ts';
import { countdown, placeText, primaryRace, searchRaces, weeksText } from '../shared/races.ts';
import { Icon, IconButton } from './parts.tsx';
import { deleteRace, loadRaceList, saveRace } from './store.ts';

const MOST = 30;

export const raceDetails = (race: Pick<Race, 'date' | 'distance'>, today: string) =>
  [raceDate(race.date, today), race.distance && `${race.distance} km`].filter(Boolean).join(' · ');

/** Above the week's workouts. */
export function Countdown({ plan, first, today, onRaces }: { plan: Plan; first: string; today: string; onRaces: () => void }) {
  const next = countdown(plan.races, first, plan.settings.weekStart, today);
  if (!next) return null;
  return (
    <button className="plain countdown" onClick={onRaces}>
      <Icon name="flag" />
      <span>
        <strong>{weeksText(next.weeks)}{next.weeks ? ' to ' : ': '}<bdi>{next.race.name}</bdi></strong>
        <span className="sum">{raceDetails(next.race, today)}</span>
      </span>
    </button>
  );
}

/** `primary` is null until the runner chooses. */
type Draft = Omit<Race, 'id' | 'distance' | 'primary'> & { id: string | null; distance: string; primary: boolean | null; offered: number[] };
const empty = (name = ''): Draft => ({ id: null, name, date: '', distance: '', url: null, primary: null, offered: [] });

function RaceForm({ start, plan, today, onDone, onCancel }: { start: Draft; plan: Plan; today: string; onDone: () => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(start);
  const [id] = useState(() => start.id ?? crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState('');
  const set = (change: Partial<Draft>) => setDraft({ ...draft, ...change });
  const over = draft.date !== '' && draft.date < today;
  const other = primaryRace(plan.races.filter((r) => r.id !== id), today);
  const primary = draft.primary ?? (!over && !other);

  const run = async (task: () => Promise<string>) => {
    setBusy(true);
    const wrong = await task();
    setBusy(false);
    setProblem(wrong);
    if (!wrong) onDone();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const typed = draft.url?.trim() ?? '';
    const url = !typed ? null : /^[a-z]+:/i.test(typed) ? typed : `https://${typed}`;
    if (!draft.name.trim()) return setProblem('Enter a name.');
    if (url && !(url.startsWith('https://') && URL.canParse(url))) return setProblem('The link must be a web address that starts with https://');
    void run(() => saveRace({ id, name: draft.name.trim(), date: draft.date, distance: draft.distance ? Number(draft.distance) : null, url, primary }));
  };
  return (
    <form className="race-form" onSubmit={submit}>
      <h2>{start.id ? 'Edit race' : 'Add race'}</h2>
      <label htmlFor="race-name">Name</label>
      <input id="race-name" dir="auto" required maxLength={200} value={draft.name} onChange={(e) => set({ name: e.target.value })} />
      <label htmlFor="race-date">Date</label>
      <input id="race-date" type="date" required min="2000-01-01" max="2099-12-31" value={draft.date} onChange={(e) => set({ date: e.target.value })} />
      <label htmlFor="race-distance">Distance in km (optional)</label>
      {draft.offered.length > 1 && (
        <div className="chips" role="group" aria-label="Distances at this race">
          {draft.offered.map((d) => <button key={d} type="button" className="btn small" aria-pressed={Number(draft.distance) === d} onClick={() => set({ distance: String(d) })}>{d}</button>)}
        </div>
      )}
      <input id="race-distance" type="number" inputMode="decimal" min="0.01" max="1000" step="any" value={draft.distance} onChange={(e) => set({ distance: e.target.value })} />
      <label htmlFor="race-url">Link (optional)</label>
      <input id="race-url" inputMode="url" autoCapitalize="none" autoComplete="off" dir="ltr" maxLength={2000} value={draft.url ?? ''} onChange={(e) => set({ url: e.target.value })} />
      <label className="check"><input type="checkbox" checked={primary} onChange={(e) => set({ primary: e.target.checked })} />Primary race</label>
      <p className="sum">
        {over ? 'Past races can be primary too. The weeks before this one count down to it.'
          : primary && other ? <>Replaces <bdi>{other.name}</bdi> as the race you count down to.</>
          : 'Each week counts down to your next primary race.'}
      </p>
      <p className="error" role="alert">{problem}</p>
      <div className="nav">
        <button className="btn main-btn" disabled={busy}>{start.id ? 'Save' : 'Add race'}</button>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        {start.id && !asking && <button type="button" className="btn danger" onClick={() => setAsking(true)}>Delete race</button>}
      </div>
      {asking && (
        <div className="nav">
          <button type="button" className="btn danger" disabled={busy} onClick={() => void run(() => deleteRace(id))}>Yes, delete this race</button>
          <button type="button" className="btn" onClick={() => setAsking(false)}>Keep it</button>
        </div>
      )}
    </form>
  );
}

function Search({ today, onPick, onOwn, onCancel }: { today: string; onPick: (race: FoundRace) => void; onOwn: (name: string) => void; onCancel: () => void }) {
  const [text, setText] = useState('');
  const [list, setList] = useState<RaceList | null | 'loading'>('loading');
  useEffect(() => {
    let open = true;
    void loadRaceList().then((l) => { if (open) setList(l); });
    return () => { open = false; };
  }, []);
  const loaded = list !== 'loading' && list && list.races.length ? list : null;
  const found = loaded ? searchRaces(loaded.races, text, today) : [];
  const enough = text.replace(/\s/g, '').length >= 2;
  const missing = loaded && (!loaded.updated.runpanel ? 'Races in Israel' : !loaded.updated.rundida ? 'Marathons abroad' : '');
  return (
    <div className="race-search">
      <h2>Add race</h2>
      <label htmlFor="race-search">Search by name</label>
      <input id="race-search" type="search" dir="auto" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
      <p className="sum">Hebrew for races in Israel, English for marathons abroad. Only upcoming races are listed. Enter past races yourself.</p>
      <div role="status">
        {list === 'loading' ? <p>Loading races…</p>
          : !loaded ? <p>The race lists couldn’t be loaded. You can still enter your race yourself.</p>
          : enough && !found.length ? <p>No upcoming race found. You can enter it yourself.</p>
          : null}
        {missing && <p>{missing} couldn’t be loaded just now.</p>}
      </div>
      {found.length > 0 && (
        <ul className="found">
          {found.slice(0, MOST).map((r) => (
            <li key={`${r.source} ${r.date} ${r.name}`}>
              <button type="button" className="plain" onClick={() => onPick(r)}>
                <bdi>{r.name}</bdi>
                <span className="sum">{[raceDate(r.date), placeText(r), r.distances.length && `${r.distances.join(', ')} km`].filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {found.length > MOST && <p className="sum">Showing {MOST} of {found.length}. Type more of the name.</p>}
      <div className="nav">
        <button type="button" className="btn" onClick={() => onOwn(text.trim())}>Enter it myself</button>
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
      </div>
      <p className="sum credit">Races in Israel from <a href="https://runpanel.co.il/run-races-list/" target="_blank" rel="noreferrer">RUNPANEL</a>, marathons abroad from <a href="https://rundida.com/" target="_blank" rel="noreferrer">RunDida</a>. Check the details on the race’s own site.</p>
    </div>
  );
}

export function Races({ plan, local, today, onBack }: { plan: Plan; /** The race lists need an account. */ local: boolean; today: string; onBack: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<'closed' | 'search' | Draft>('closed');
  useEffect(() => { if (step !== 'closed' && !dialog.current!.open) dialog.current!.showModal(); }, [step]);
  const close = () => dialog.current!.close();
  const edit = (r: Race) => setStep({ ...r, distance: r.distance ? String(r.distance) : '', offered: [] });
  const pick = (r: FoundRace) => setStep({ ...empty(r.name), date: r.date, distance: r.distances.length === 1 ? String(r.distances[0]) : '', url: r.url, offered: r.distances });

  const coming = plan.races.filter((r) => r.date >= today).sort((a, b) => Number(b.primary) - Number(a.primary) || a.date.localeCompare(b.date));
  const past = plan.races.filter((r) => r.date < today).sort((a, b) => b.date.localeCompare(a.date));
  const rows = (races: Race[]) => (
    <ul className="races">
      {races.map((r) => (
        <li key={r.id}>
          <div>
            <p className="name"><bdi>{r.name}</bdi>{r.primary && <span className="tag">Primary</span>}</p>
            <p className="sum">{[raceDate(r.date), r.distance && `${r.distance} km`].filter(Boolean).join(' · ')}</p>
            {r.url && <a href={r.url} target="_blank" rel="noreferrer" aria-label={`Race website: ${r.name}`}>Race website</a>}
          </div>
          <button className="btn" aria-label={`Edit ${r.name}`} onClick={() => edit(r)}>Edit</button>
        </li>
      ))}
    </ul>
  );
  return (
    <main className="settings">
      <div className="bar"><IconButton icon="prev" label="Back" onClick={onBack} /><h1>Races</h1>
        <button className="btn main-btn" onClick={() => setStep(local ? empty() : 'search')}>Add race</button>
      </div>
      {coming.length ? rows(coming) : <div className="none"><h2>No upcoming races</h2><p>Add the race you’re training for to see how many weeks are left.</p></div>}
      {past.length > 0 && <><h2 className="group">Past races</h2>{rows(past)}</>}
      <dialog ref={dialog} aria-label="Race" onClose={() => setStep('closed')} onClick={(e) => e.target === dialog.current && step === 'search' && close()}>
        {step === 'search' ? <Search today={today} onPick={pick} onOwn={(name) => setStep(empty(name))} onCancel={close} />
          : step !== 'closed' && <RaceForm start={step} plan={plan} today={today} onDone={close} onCancel={close} />}
      </dialog>
    </main>
  );
}

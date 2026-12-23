import type { Plan, PlanWorkout } from '../shared/api.ts';
import { addDays, weekStart } from '../shared/dates.ts';
import { dayNumber, estimate, findBasePace, summarize, weekday, weekLabel } from '../shared/format.ts';
import { Icon, IconButton, Mixed, Profile } from './parts.tsx';
import { type AppState, markSeen, refresh, setDone } from './store.ts';
import { ago } from './time.ts';

export const dayOf = (w: PlanWorkout) => w.movedTo ?? w.date;

/** Workouts belong to the coach's week. Moving one never takes it out of that week. */
export const inWeek = (plan: Plan, first: string) =>
  plan.workouts
    .filter((w) => weekStart(w.date, plan.settings.weekStart) === first)
    .sort((a, b) => dayOf(a).localeCompare(dayOf(b)));

function Banner({ state, now }: { state: AppState; now: number }) {
  const { error, errorSince } = state.plan!.sync;
  const banner = (title: string, text: string) => <div className="banner" role="alert"><strong>{title}</strong>{text}</div>;
  if (state.offline) return banner('You’re offline', 'This is your saved plan. Changes you make here will sync later.');
  if (state.loginMissing) return banner('The sub-x login isn’t set up yet', 'Add it in your Cloudflare settings, then refresh.');
  if (error === 'login') return banner('Sub-x didn’t accept the login', 'You’re seeing your saved plan. Update the password in your Cloudflare settings, then refresh.');
  if (error === 'bot-check') return banner('Sub-x is blocking automatic checks for now', 'You’re seeing your saved plan. The app will try again in about an hour.');
  if (error && errorSince && now - errorSince > 86_400_000) return banner('Sub-x hasn’t answered for a day', 'You’re seeing your saved plan. The app keeps trying every hour.');
  return null;
}

function Row({ w, today, scale, basePace, selected, onOpen }: { w: PlanWorkout; today: string; scale: number; basePace: number; selected: boolean; onOpen: () => void }) {
  const day = dayOf(w);
  return (
    <li className={`row ${w.done ? 'done' : ''} ${selected ? 'sel' : ''} ${day === today ? 'today' : ''}`}>
      <button className="plain open" onClick={onOpen}>
        <span className="day"><span>{weekday(day, 'short')}</span><b>{dayNumber(day)}</b></span>
        <span className="main">
          <span className="name"><bdi>{w.name || 'Workout'}</bdi>{w.change && <span className="tag">{w.change.before ? 'Changed' : 'New'}</span>}</span>
          <span className="sum"><Mixed text={summarize(w.steps)} /></span>
          <Profile steps={w.steps} basePace={basePace} scale={scale} />
          {w.notes && <span className="snip" dir="auto"><Mixed text={w.notes.split('\n')[0]!} /></span>}
          {w.movedTo && <span className="moved">Coach planned {weekday(w.date)}</span>}
        </span>
      </button>
      <button className="plain icon tick" aria-pressed={w.done} aria-label={`Done: ${w.name || 'Workout'}`} onClick={() => setDone(w.key, !w.done)}>
        <span className="box"><Icon name="tick" /></span>
      </button>
    </li>
  );
}

export function Week({ state, first, today, now, selected, onWeek, onOpen, onSettings }: {
  state: AppState; first: string; today: string; now: number; selected?: string;
  onWeek: (first: string) => void; onOpen: (key: string) => void; onSettings: () => void;
}) {
  const plan = state.plan!;
  const workouts = inWeek(plan, first);
  const removed = plan.removed.filter((r) => weekStart(r.date, plan.settings.weekStart) === first);
  const left = workouts.filter((w) => !w.done).length;
  const basePace = findBasePace(plan.workouts);
  const scale = Math.max(1, ...workouts.map((w) => estimate(w.steps, basePace).meters));
  const dates = plan.workouts.map((w) => w.date);
  const current = weekStart(today, plan.settings.weekStart);
  const earliest = weekStart([current, ...dates].sort()[0]!, plan.settings.weekStart);
  const latest = weekStart([addDays(current, 7), ...dates].sort().at(-1)!, plan.settings.weekStart);
  const last = addDays(first, 6);

  return (
    <>
      <header className="top">
        <div>
          <h1>{weekLabel(first, last)}</h1>
          <p className="left">{workouts.length ? (left ? `${left} of ${workouts.length} left` : 'All done') : 'No workouts'}</p>
        </div>
        <div className="nav">
          <IconButton icon="prev" label="Previous week" disabled={first <= earliest} onClick={() => onWeek(addDays(first, -7))} />
          <IconButton icon="next" label="Next week" disabled={first >= latest} onClick={() => onWeek(addDays(first, 7))} />
        </div>
        <div className="status">
          <span>{state.refreshing ? 'Checking sub-x…' : plan.sync.lastSuccess ? `Updated ${ago(plan.sync.lastSuccess, now)}` : 'Not updated yet'}</span>
          <span className="nav">
            {first !== current && <button className="plain text" onClick={() => onWeek(current)}>This week</button>}
            <IconButton icon="sync" label="Check for updates" className={state.refreshing ? 'spin' : ''} disabled={state.refreshing} onClick={() => void refresh()} />
            <IconButton icon="settings" label="Settings" onClick={onSettings} />
          </span>
        </div>
      </header>
      <Banner state={state} now={now} />
      {workouts.length || removed.length ? (
        <ul className="week">
          {Array.from({ length: 7 }, (_, i) => addDays(first, i)).map((day) => {
            const rows = workouts.filter((w) => dayOf(w) === day);
            const gone = removed.filter((r) => r.date === day);
            return [
              ...rows.map((w) => <Row key={w.key} w={w} today={today} scale={scale} basePace={basePace} selected={w.key === selected} onOpen={() => onOpen(w.key)} />),
              ...gone.map((r) => (
                <li key={r.key} className="off gone">
                  <span>{weekday(day, 'short')}</span><span>{dayNumber(day)}</span>
                  <span className="grow">Your coach removed <bdi>{r.name || 'a workout'}</bdi></span>
                  <button className="btn small" onClick={() => void markSeen(r.key, r.at)}>Got it</button>
                </li>
              )),
              !rows.length && !gone.length && <li key={day} className="off"><span>{weekday(day, 'short')}</span><span>{dayNumber(day)}</span><span>Rest</span></li>,
            ];
          })}
        </ul>
      ) : (
        <div className="none">
          {last < today
            ? <h2>No workouts this week</h2>
            : <><h2>Your coach hasn’t published this week</h2><p>It will appear here when it’s ready.</p></>}
        </div>
      )}
    </>
  );
}

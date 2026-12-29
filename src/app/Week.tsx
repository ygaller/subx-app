import type { Plan, PlanWorkout } from '../shared/api.ts';
import { addDays, weekStart } from '../shared/dates.ts';
import { dayNumber, estimate, findBasePace, summarize, weekday, weekDistance, weekLabel } from '../shared/format.ts';
import { weekLoadText, workoutLoadText } from '../shared/load.ts';
import { type PlacedRun, runCount, runTotal } from '../shared/runs.ts';
import { Header } from './Header.tsx';
import { Icon, Mixed, Profile } from './parts.tsx';
import { Countdown } from './Races.tsx';
import { RunLoader, RunRow } from './Runs.tsx';
import { Swipe } from './Swipe.tsx';
import { type AppState, markSeen, setDone } from './store.ts';

export const dayOf = (w: PlanWorkout) => w.movedTo ?? w.date;

/** Workouts belong to the coach's week. Moving one never takes it out of that week. */
export const inWeek = (plan: Plan, first: string) =>
  plan.workouts
    .filter((w) => weekStart(w.date, plan.settings.weekStart) === first)
    .sort((a, b) => dayOf(a).localeCompare(dayOf(b)));

function Row({ w, today, scale, basePace, load, selected, onOpen }: { w: PlanWorkout; today: string; scale: number; basePace: number; load: string; selected: boolean; onOpen: () => void }) {
  const day = dayOf(w);
  return (
    <li className={`row ${w.done ? 'done' : ''} ${selected ? 'sel' : ''} ${day === today ? 'today' : ''}`}>
      <button className="plain open" onClick={onOpen}>
        <span className="day"><span>{weekday(day, 'short')}</span><b>{dayNumber(day)}</b></span>
        <span className="main">
          <span className="name"><bdi>{w.name || 'Workout'}</bdi>{w.change && <span className="tag">{w.change.before ? 'Changed' : 'New'}</span>}</span>
          <span className="sum"><Mixed text={summarize(w.steps)} /></span>
          <Profile steps={w.steps} basePace={basePace} scale={scale} />
          {load && <span className="load">{load}</span>}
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

export function Week({ state, runs, first, today, now, selected, onWeek, onOpen, onMonth, onRaces, onPerformance, onImport, onSettings }: {
  state: AppState; runs: PlacedRun[]; first: string; today: string; now: number; selected?: string;
  onWeek: (first: string) => void; onOpen: (key: string) => void; onMonth: () => void; onRaces: () => void; onPerformance: () => void; onImport: () => void; onSettings: () => void;
}) {
  const plan = state.plan!;
  const workouts = inWeek(plan, first);
  const removed = plan.removed.filter((r) => weekStart(r.date, plan.settings.weekStart) === first);
  const races = plan.races.filter((r) => weekStart(r.date, plan.settings.weekStart) === first);
  const ran = runs.filter((r) => weekStart(r.date, plan.settings.weekStart) === first);
  const planned = workouts.length > 0 || removed.length > 0;
  const left = workouts.filter((w) => !w.done).length;
  const basePace = findBasePace(plan.workouts);
  const scale = Math.max(1, ...workouts.map((w) => estimate(w.steps, basePace).meters));
  const dates = plan.workouts.map((w) => w.date);
  const current = weekStart(today, plan.settings.weekStart);
  const earliest = weekStart([current, ...dates, ...runs.slice(0, 1).map((r) => r.date)].sort()[0]!, plan.settings.weekStart);
  const latest = weekStart([addDays(current, 7), ...dates, ...plan.races.map((r) => r.date)].sort().at(-1)!, plan.settings.weekStart);
  const last = addDays(first, 6);
  // Weeks from before the app was in use were never ticked.
  const tracked = !plan.trackedFrom || last >= plan.trackedFrom;
  const coach = !workouts.length ? 'No workouts'
    : !tracked ? `${workouts.length} workout${workouts.length === 1 ? '' : 's'}`
    : left ? `${left} of ${workouts.length} left` : 'All done';

  const totals = [weekLoadText(workouts, plan.settings), weekDistance(workouts, basePace)].filter(Boolean).join(' · ');
  const run = runTotal(ran);
  const count = state.show === 'plan' ? coach : state.show === 'garmin' ? runCount(ran.length) : `${coach} · ${runCount(ran.length)}`;

  const onPrev = first > earliest ? () => onWeek(addDays(first, -7)) : undefined;
  const onNext = first < latest ? () => onWeek(addDays(first, 7)) : undefined;

  return (
    <>
      <Header state={state} now={now} title={weekLabel(first, last)} count={count} totals={[totals && run ? `${totals} planned` : totals, run].filter(Boolean).join(' · ')} unit="week" view="week"
        onPrev={onPrev} onNext={onNext}
        onCurrent={first === current ? undefined : () => onWeek(current)}
        onView={onMonth} onRaces={onRaces} onPerformance={onPerformance} onImport={onImport} onSettings={onSettings} />
      <RunLoader state={state} earliest={!onPrev} onImport={onImport} />
      <Swipe onPrev={onPrev} onNext={onNext}>
        <Countdown plan={plan} first={first} today={today} onRaces={onRaces} />
        {(planned || races.length > 0 || ran.length > 0) && (
          <ul className="week">
            {Array.from({ length: 7 }, (_, i) => addDays(first, i)).map((day) => {
              const rows = workouts.filter((w) => dayOf(w) === day);
              const gone = removed.filter((r) => r.date === day);
              const done = ran.filter((r) => r.date === day);
              const racing = races.filter((r) => r.date === day);
              return [
                ...racing.map((r) => (
                  <li key={r.id} className="off race">
                    <span>{weekday(day, 'short')}</span><span>{dayNumber(day)}</span><Icon name="flag" />
                    <button className="plain grow" onClick={onRaces}><bdi>{r.name}</bdi>{r.distance && <span className="sum"> {r.distance} km</span>}</button>
                  </li>
                )),
                ...rows.map((w) => <Row key={w.key} w={w} today={today} scale={scale} basePace={basePace} load={workoutLoadText(w, plan.settings)} selected={w.key === selected} onOpen={() => onOpen(w.key)} />),
                ...done.map((r) => <RunRow key={r.id} run={r} today={today} settings={plan.settings} />),
                ...gone.map((r) => (
                  <li key={r.key} className="off gone">
                    <span>{weekday(day, 'short')}</span><span>{dayNumber(day)}</span>
                    <span className="grow">Your coach removed <bdi>{r.name || 'a workout'}</bdi></span>
                    <button className="btn small" onClick={() => void markSeen(r.key, r.at)}>Got it</button>
                  </li>
                )),
                planned && !rows.length && !gone.length && !racing.length && !done.length && <li key={day} className="off"><span>{weekday(day, 'short')}</span><span>{dayNumber(day)}</span><span>Rest</span></li>,
              ];
            })}
          </ul>
        )}
        {!planned && !ran.length && (
          <div className="none">
            {state.show === 'garmin' ? <h2>No runs this week</h2> : last < today
              ? <h2>No workouts this week</h2>
              : <><h2>Your coach hasn’t published this week</h2><p>It will appear here when it’s ready.</p></>}
          </div>
        )}
      </Swipe>
    </>
  );
}

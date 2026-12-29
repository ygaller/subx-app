import type { Plan, PlanWorkout, Race } from '../shared/api.ts';
import { addDays, addMonths, monthDays, monthStart, weekStart } from '../shared/dates.ts';
import { dayNumber, estimate, findBasePace, monthLabel, summarize, totalText, weekday, wholeKm } from '../shared/format.ts';
import { workoutLoadText } from '../shared/load.ts';
import { countdown, weeksText } from '../shared/races.ts';
import { type PlacedRun, runCount, runKm, runTotal } from '../shared/runs.ts';
import { Header } from './Header.tsx';
import { Icon, Mixed, Profile } from './parts.tsx';
import { raceDetails } from './Races.tsx';
import { RunFacts, RunLoader } from './Runs.tsx';
import { Swipe } from './Swipe.tsx';
import { type AppState, markSeen, setDone } from './store.ts';
import { dayOf } from './Week.tsx';

const distance = (workouts: PlanWorkout[], basePace: number) => {
  const meters = workouts.reduce((sum, w) => sum + estimate(w.steps, basePace).meters, 0);
  return meters ? wholeKm(meters) : '';
};

function Cell({ day, month, today, workouts, runs, removed, races, weeks, basePace, selected, onSelect }: {
  day: string; month: string; today: string; workouts: PlanWorkout[]; runs: PlacedRun[]; removed: Plan['removed']; races: Race[]; weeks: number | null; basePace: number; selected: boolean; onSelect: () => void;
}) {
  const look = `cell ${monthStart(day) === month ? '' : 'out'} ${day === today ? 'today' : ''}`;
  const w = workouts[0];
  const left = weeks !== null && (
    <span className="weeks">
      <span className="tiny" aria-hidden="true">{weeks ? `${weeks} wk` : 'Race'}</span>
      <span className="full">{weeks ? `${weeksText(weeks)} to go` : 'Race week'}</span>
    </span>
  );
  if (!w && !runs.length && !removed.length && !races.length) return <div className={look}><span className="n"><b>{dayNumber(day)}</b></span>{left}</div>;
  const done = Boolean(w) && workouts.every((x) => x.done);
  const news = removed.length > 0 || workouts.some((x) => x.change);
  const km = distance(workouts, basePace);
  const far = runs.reduce((sum, r) => sum + r.meters, 0);
  const label = [
    `${weekday(day)} ${dayNumber(day)}`, ...races.map((r) => `Race: ${r.name}`), ...workouts.map((x) => x.name || 'Workout'), km && `about ${km}`, runs.length > 0 && `ran ${runKm(runs) || runCount(runs.length)}`,
    weeks !== null && (weeks ? `${weeksText(weeks)} to your primary race` : 'race week'),
    news && (w ? 'changed' : 'workout removed'), done && 'done',
  ].filter(Boolean).join(', ');
  return (
    <button className={`${look} ${done ? 'isdone' : ''}`} aria-pressed={selected} aria-label={label} onClick={onSelect}>
      <span className="n"><b>{dayNumber(day)}</b>{races.length > 0 && <span className="flag"><Icon name="flag" /></span>}{news ? <span className="new" /> : done && <span className="dot"><Icon name="tick" /></span>}</span>
      {left}
      {races.map((r) => <span key={r.id} className="nm"><bdi>{r.name}</bdi></span>)}
      {w && <><span className="nm"><bdi>{w.name || 'Workout'}</bdi></span><Profile steps={w.steps} basePace={basePace} height={24} /><span className="km">{km}</span></>}
      {runs.length > 0 && <span className={`km ran ${w ? '' : 'alone'}`}><i />{far ? wholeKm(far) : 'Run'}</span>}
    </button>
  );
}

export function Month({ state, runs, month, today, now, selected, onMonth, onSelect, onOpen, onWeek, onRaces, onPerformance, onImport, onSettings }: {
  state: AppState; runs: PlacedRun[]; month: string; today: string; now: number; selected: string | null;
  onMonth: (month: string) => void; onSelect: (day: string) => void; onOpen: (w: PlanWorkout) => void; onWeek: () => void; onRaces: () => void; onPerformance: () => void; onImport: () => void; onSettings: () => void;
}) {
  const plan = state.plan!;
  const basePace = findBasePace(plan.workouts);
  const totals = (w: PlanWorkout) => [w.steps.length > 1 && totalText(w.steps, basePace), workoutLoadText(w, plan.settings)].filter(Boolean).join(' · ');
  const days = monthDays(month, plan.settings.weekStart);
  const on = (day: string) => plan.workouts.filter((w) => dayOf(w) === day);
  const ranOn = (day: string) => runs.filter((r) => r.date === day);
  const ran = runs.filter((r) => monthStart(r.date) === month);
  const gone = (day: string) => plan.removed.filter((r) => r.date === day);
  const racing = (day: string) => plan.races.filter((r) => r.date === day);
  const { weekStart: startDay } = plan.settings;
  const weeksAt = (day: string) => (weekStart(day, startDay) === day ? countdown(plan.races, day, startDay, today)?.weeks ?? null : null);
  const mine = plan.workouts.filter((w) => monthStart(dayOf(w)) === month).sort((a, b) => dayOf(a).localeCompare(dayOf(b)));
  const done = mine.filter((w) => w.done).length;

  const current = monthStart(today);
  const all = plan.workouts.map(dayOf).sort();
  const earliest = monthStart([current, ...all, ...runs.slice(0, 1).map((r) => r.date)].sort()[0]!);
  const latest = monthStart([addMonths(current, 1), ...all, ...plan.races.map((r) => r.date)].sort().at(-1)!);
  // Months from before the app was in use were never ticked, so a count would mislead.
  const tracked = !plan.trackedFrom || addMonths(month, 1) > plan.trackedFrom;
  const coach = !mine.length ? 'No workouts' : tracked ? `${done} of ${mine.length} done` : `${mine.length} workout${mine.length === 1 ? '' : 's'}`;
  const count = state.show === 'plan' ? coach : state.show === 'garmin' ? runCount(ran.length) : `${coach} · ${runCount(ran.length)}`;

  const busy = [...mine.map(dayOf), ...ran.map((r) => r.date), ...plan.races.map((r) => r.date).filter((d) => monthStart(d) === month)].sort();
  const day = selected && days.includes(selected) ? selected : busy.find((d) => d >= today) ?? busy[0];
  const name = monthLabel(month, today);

  const onPrev = month > earliest ? () => onMonth(addMonths(month, -1)) : undefined;
  const onNext = month < latest ? () => onMonth(addMonths(month, 1)) : undefined;

  return (
    <div className="month">
      <main>
        <Header state={state} now={now} title={name} count={count} totals={runTotal(ran)} unit="month" view="month"
          onPrev={onPrev} onNext={onNext}
          onCurrent={month === current ? undefined : () => onMonth(current)}
          onView={onWeek} onRaces={onRaces} onPerformance={onPerformance} onImport={onImport} onSettings={onSettings} />
        <RunLoader state={state} earliest={!onPrev} onImport={onImport} />
        <Swipe onPrev={onPrev} onNext={onNext}>
          <div className="grid">
            {days.slice(0, 7).map((d) => <div key={d} className="dow">{weekday(d, 'short')}</div>)}
            {days.map((d) => <Cell key={d} day={d} month={month} today={today} workouts={on(d)} runs={ranOn(d)} removed={gone(d)} races={racing(d)} weeks={weeksAt(d)} basePace={basePace} selected={d === day} onSelect={() => onSelect(d)} />)}
          </div>
        </Swipe>
        <div className="key legend">
          {state.show !== 'garmin' && <><span><i className="easy" />Easy</span><span><i className="steady" />Steady</span><span><i className="hard" />Hard</span></>}
          {state.show !== 'plan' && <span><i className="run" />Garmin run</span>}
        </div>
      </main>
      <section className="side" aria-label="Selected day">
        {day && racing(day).map((r) => (
          <div key={r.id} className="pick">
            <p className="sum">{r.primary ? 'Primary race' : 'Race'}</p>
            <h2><bdi>{r.name}</bdi></h2>
            <p className="sum">{raceDetails(r, today)}</p>
            <div className="nav"><button className="btn" onClick={onRaces}>Open races</button></div>
          </div>
        ))}
        {day ? on(day).map((w) => (
          <div key={w.key} className="pick">
            <p className="sum">{weekday(day)} {dayNumber(day)}{w.movedTo && `, coach planned ${weekday(w.date)}`}</p>
            <h2><bdi>{w.name || 'Workout'}</bdi> {w.change && <span className="tag">{w.change.before ? 'Changed' : 'New'}</span>}</h2>
            <p className="sum"><Mixed text={summarize(w.steps)} /></p>
            {totals(w) && <p className="sum">{totals(w)}</p>}
            <Profile steps={w.steps} basePace={basePace} height={44} />
            <div className="nav">
              <button className="btn main-btn" onClick={() => onOpen(w)}>Open workout</button>
              <button className="btn" onClick={() => setDone(w.key, !w.done)}>{w.done ? 'Mark as not done' : 'Done'}</button>
            </div>
          </div>
        )) : (
          <div className="none">
            {state.show === 'garmin' ? <h2>No runs in {name}</h2> : addDays(addMonths(month, 1), -1) < today
              ? <h2>No workouts in {name}</h2>
              : <><h2>Your coach hasn’t published {name}</h2><p>Workouts will appear here when they’re ready.</p></>}
          </div>
        )}
        {day && ranOn(day).map((r) => (
          <div key={r.id} className="pick ran">
            <p className="sum">{weekday(day)} {dayNumber(day)}</p>
            <h2><Icon name="watch" /> <bdi>{r.name || 'Run'}</bdi></h2>
            <RunFacts run={r} settings={plan.settings} />
          </div>
        ))}
        {day && gone(day).map((r) => (
          <div key={r.key} className="pick news">
            <p>Your coach removed <bdi>{r.name || 'a workout'}</bdi></p>
            <div className="nav"><button className="btn" onClick={() => void markSeen(r.key, r.at)}>Got it</button></div>
          </div>
        ))}
      </section>
    </div>
  );
}

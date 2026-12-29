import type { Plan } from '../shared/api.ts';
import { dayNumber, monthLabel, weekday } from '../shared/format.ts';
import { performanceText } from '../shared/performance.ts';
import { type PlacedRun, runText } from '../shared/runs.ts';
import { Icon } from './parts.tsx';
import { type AppState, loadAllRuns } from './store.ts';

/** What Garmin recorded, and the score. */
export function RunFacts({ run, settings }: { run: PlacedRun; settings: Plan['settings'] }) {
  const score = performanceText(run, settings);
  return (
    <>
      <span className="sum facts">{runText(run)}</span>
      {score && <span className="load">{score}</span>}
    </>
  );
}

/** A run in the week. There is nothing more to know about it, so it doesn't open. */
export function RunRow({ run, today, settings }: { run: PlacedRun; today: string; settings: Plan['settings'] }) {
  return (
    <li className={`row ran ${run.date === today ? 'today' : ''}`}>
      <div className="open">
        <span className="day"><span>{weekday(run.date, 'short')}</span><b>{dayNumber(run.date)}</b></span>
        <span className="main">
          <span className="name"><Icon name="watch" /><bdi>{run.name || 'Run'}</bdi></span>
          <RunFacts run={run} settings={settings} />
        </span>
      </div>
    </li>
  );
}

/** Loading the runs, until sub-x has no more. At the start of what there is, the way to add older ones. */
export function RunLoader({ state: { local, show, runs, loadingRuns, offline }, earliest, onImport }: { state: Pick<AppState, 'local' | 'show' | 'runs' | 'loadingRuns' | 'offline'>; earliest: boolean; onImport: () => void }) {
  if (local || show === 'plan') return null;
  if (runs.complete) {
    return earliest && !runs.imported.length ? (
      <div className="loader"><p>These are all the runs sub-x has.</p><button className="btn" onClick={onImport}>Add older runs</button></div>
    ) : null;
  }
  return (
    <div className="loader">
      <p role="status">
        {loadingRuns ? `Loading… back to ${monthLabel(loadingRuns, '')}`
          : runs.loadedFrom ? `Loaded back to ${monthLabel(runs.loadedFrom, '')}.`
          : 'Load your runs from sub-x. They’re kept on this device only.'}
      </p>
      {!loadingRuns && <button className="btn main-btn" disabled={offline} onClick={() => void loadAllRuns()}>{runs.loadedFrom ? 'Continue loading' : 'Load all my runs'}</button>}
    </div>
  );
}

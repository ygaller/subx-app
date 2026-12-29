import { IconButton } from './parts.tsx';
import { type AppState, refresh, setShow, type Show } from './store.ts';
import { ago } from './time.ts';

function Banner({ state, now }: { state: AppState; now: number }) {
  const { error, errorSince } = state.plan!.sync;
  const banner = (title: string, text: string) => <div className="banner" role="alert"><strong>{title}</strong>{text}</div>;
  if (state.offline) return banner('You’re offline', 'This is your saved plan. Changes you make here will sync later.');
  if (error === 'login') return banner('Sub-x didn’t accept your sign-in', 'You’re seeing your saved plan. Sign out in Settings, then sign in again.');
  if (error === 'bot-check') return banner('Sub-x is blocking automatic checks for now', 'You’re seeing your saved plan. Try again in about an hour.');
  if (error && errorSince && now - errorSince > 86_400_000) return banner('Sub-x hasn’t answered for a day', 'You’re seeing your saved plan. The app tries again each time you open it.');
  return null;
}

const SHOWS: [Show, string][] = [['plan', 'Coach'], ['garmin', 'Garmin'], ['both', 'Both']];

/** Shared by the week and the month. Without `onPrev` or `onNext` there is nothing more in that direction. */
export function Header({ state, now, title, count, totals, unit, view, onPrev, onNext, onCurrent, onView, onRaces, onPerformance, onImport, onSettings }: {
  state: AppState; now: number; title: string; count: string; totals?: string; unit: 'week' | 'month'; view: 'week' | 'month';
  onPrev?: () => void; onNext?: () => void; onCurrent?: () => void; onView: () => void; onRaces: () => void; onPerformance: () => void; onImport: () => void; onSettings: () => void;
}) {
  const { local } = state;
  const { lastSuccess } = state.plan!.sync;
  const go = (to: 'week' | 'month') => () => { if (to !== view) onView(); };
  return (
    <>
      <header className="top">
        <div>
          <h1>{title}</h1>
          <p className="left">{count}</p>
          {totals && <p className="totals">{totals}</p>}
        </div>
        <div className="nav">
          <IconButton icon="prev" label={`Previous ${unit}`} disabled={!onPrev} onClick={() => onPrev?.()} />
          <IconButton icon="next" label={`Next ${unit}`} disabled={!onNext} onClick={() => onNext?.()} />
        </div>
        <div className="status">
          <div className="switch" role="group" aria-label="View">
            <button aria-pressed={view === 'week'} onClick={go('week')}>Week</button>
            <button aria-pressed={view === 'month'} onClick={go('month')}>Month</button>
          </div>
          <span className="nav">
            {onCurrent && <button className="plain text" onClick={onCurrent}>This {unit}</button>}
            {!local && <IconButton icon="sync" label="Check for updates" className={state.refreshing ? 'spin' : ''} disabled={state.refreshing} onClick={() => void refresh()} />}
            <IconButton icon="settings" label="Settings" onClick={onSettings} />
          </span>
        </div>
        {!local && <div className="switch shows" role="group" aria-label="Show">
          {SHOWS.map(([show, name]) => <button key={show} aria-pressed={state.show === show} onClick={() => setShow(show)}>{name}</button>)}
        </div>}
        <div className="foot">
          {local ? <button className="plain text" onClick={onImport}>Import runs</button>
            : <p className="updated">{state.refreshing ? 'Checking sub-x…' : lastSuccess ? `Updated ${ago(lastSuccess, now)}` : 'Not updated yet'}</p>}
          <span className="nav">
            <button className="plain text" onClick={onPerformance}>Performance</button>
            <button className="plain text" onClick={onRaces}>Races</button>
          </span>
        </div>
      </header>
      {!local && <Banner state={state} now={now} />}
    </>
  );
}

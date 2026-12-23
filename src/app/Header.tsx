import { IconButton } from './parts.tsx';
import { type AppState, refresh } from './store.ts';
import { ago } from './time.ts';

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

/** Shared by the week and the month. Without `onPrev` or `onNext` there is nothing more in that direction. */
export function Header({ state, now, title, count, unit, view, onPrev, onNext, onCurrent, onView, onSettings }: {
  state: AppState; now: number; title: string; count: string; unit: 'week' | 'month'; view: 'week' | 'month';
  onPrev?: () => void; onNext?: () => void; onCurrent?: () => void; onView: () => void; onSettings: () => void;
}) {
  const { lastSuccess } = state.plan!.sync;
  const go = (to: 'week' | 'month') => () => { if (to !== view) onView(); };
  return (
    <>
      <header className="top">
        <div>
          <h1>{title}</h1>
          <p className="left">{count}</p>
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
            <IconButton icon="sync" label="Check for updates" className={state.refreshing ? 'spin' : ''} disabled={state.refreshing} onClick={() => void refresh()} />
            <IconButton icon="settings" label="Settings" onClick={onSettings} />
          </span>
        </div>
        <p className="updated">{state.refreshing ? 'Checking sub-x…' : lastSuccess ? `Updated ${ago(lastSuccess, now)}` : 'Not updated yet'}</p>
      </header>
      <Banner state={state} now={now} />
    </>
  );
}

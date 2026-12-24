import { useState } from 'react';
import { notify, request } from './store.ts';

/** Shows the workouts in Google Calendar through a private link. */
export function CalendarSettings() {
  const [asking, setAsking] = useState(false);
  const copy = async (replace: boolean) => {
    setAsking(false);
    const res = await request('POST', 'calendar', { replace });
    if (!res?.ok) return notify(res ? 'That didn’t work. Try again.' : 'You’re offline. Try again when you’re connected.');
    const { path } = (await res.json()) as { path: string };
    try {
      await navigator.clipboard.writeText(location.origin + path);
      notify(replace ? 'New link copied. The old one no longer works.' : 'Link copied');
    } catch {
      notify('The link couldn’t be copied. Try again.');
    }
  };
  return (
    <div className="field">
      <div>
        <strong>Calendar link</strong>
        <p>Shows your workouts in Google Calendar, as of the last time this app checked sub-x. On a computer, open Google Calendar, choose Other calendars, then From URL, and paste the link. Anyone with this link can see your workouts.</p>
      </div>
      {asking ? (
        <div className="nav">
          <button className="btn" onClick={() => void copy(true)}>Replace and stop the old link</button>
          <button className="btn" onClick={() => setAsking(false)}>Cancel</button>
        </div>
      ) : (
        <div className="nav">
          <button className="btn" onClick={() => void copy(false)}>Copy link</button>
          <button className="btn" onClick={() => setAsking(true)}>Replace link</button>
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import type { Plan } from '../shared/api.ts';
import { type Checks } from '../shared/schedule.ts';
import { type Alerts, alertsOnThisDevice, sendTest, turnOff, turnOn } from './notifications.ts';
import { notify, saveSettings } from './store.ts';

const TIMES: Record<Checks, string> = { 1: 'Once a day, at 07:00.', 3: 'At 07:00, 10:00, 13:00, 16:00 and 19:00.', h: 'Every hour from 07:00 to 21:00.' };

export function AlertSettings({ plan }: { plan: Plan }) {
  const [alerts, setAlerts] = useState<Alerts | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => void alertsOnThisDevice().then(setAlerts), []);

  const run = async (task: () => Promise<string>) => {
    setBusy(true);
    const message = await task().catch(() => 'That didn’t work. Try again.');
    setAlerts(await alertsOnThisDevice());
    setBusy(false);
    if (message) notify(message);
  };
  const toggle = () => run(async () => {
    if (alerts !== 'on') return (await turnOn(plan)) || 'Notifications are on';
    await turnOff();
    return 'Notifications are off';
  });

  return (
    <>
      <h2 className="group">Notifications</h2>
      <div className="field">
        <div>
          <label htmlFor="alerts">Plan change notifications</label>
          <p id="alerts-help">
            {alerts === 'blocked' ? 'Blocked for this app. Allow notifications in your browser or phone settings, then come back.'
              : alerts === 'unsupported' ? 'This browser can’t show notifications.'
              : 'On this device. Your phone checks sub-x and notifies you only when your plan changes. A quiet “Checking your plan” can appear for a moment.'}
          </p>
        </div>
        <input id="alerts" type="checkbox" aria-describedby="alerts-help" checked={alerts === 'on'} disabled={busy || !alerts || alerts === 'blocked' || alerts === 'unsupported'} onChange={() => void toggle()} />
        {alerts === 'on' && <button className="btn" disabled={busy} onClick={() => void run(sendTest)}>Send a test notification</button>}
      </div>
      {alerts === 'on' && (
        <div className="field">
          <div><label htmlFor="checks">Check for changes</label><p>{TIMES[plan.settings.checks]} Never at night.</p></div>
          <select id="checks" value={plan.settings.checks} onChange={(e) => void saveSettings({ checks: e.target.value as Checks }, 'Check times saved')}>
            <option value="1">Once a day</option><option value="3">Every 3 hours</option><option value="h">Every hour</option>
          </select>
        </div>
      )}
    </>
  );
}

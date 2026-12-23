import { useEffect, useState } from 'react';
import type { Plan } from '../shared/api.ts';
import { type Alerts, alertsOnThisDevice, sendTest, turnOff, turnOn } from './notifications.ts';
import { notify, saveSettings } from './store.ts';

export function AlertSettings({ settings }: { settings: Plan['settings'] }) {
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
    if (alerts !== 'on') return (await turnOn()) || 'Notifications are on';
    await turnOff();
    return 'Notifications are off';
  });
  const time = (field: 'quietFrom' | 'quietTo', label: string) => (
    <input type="time" aria-label={label} defaultValue={settings[field]} key={settings[field]} required
      onBlur={(e) => { const v = e.target.value; if (v && v !== settings[field]) void saveSettings({ [field]: v }, 'Quiet hours saved'); }} />
  );

  return (
    <>
      <div className="field">
        <div>
          <label htmlFor="alerts">Plan change notifications</label>
          <p id="alerts-help">
            {alerts === 'blocked' ? 'Blocked for this app. Allow notifications in your browser or phone settings, then come back.'
              : alerts === 'unsupported' ? 'This browser can’t show notifications.'
              : 'On this device. One notification for everything that changed.'}
          </p>
        </div>
        <input id="alerts" type="checkbox" aria-describedby="alerts-help" checked={alerts === 'on'} disabled={busy || !alerts || alerts === 'blocked' || alerts === 'unsupported'} onChange={() => void toggle()} />
        {alerts === 'on' && <button className="btn" disabled={busy} onClick={() => void run(sendTest)}>Send a test notification</button>}
      </div>
      <div className="field">
        <div><strong>Quiet hours</strong><p>Changes found during these hours arrive when they end.</p></div>
        <div className="times">{time('quietFrom', 'Quiet from')} to {time('quietTo', 'Quiet until')}</div>
      </div>
    </>
  );
}

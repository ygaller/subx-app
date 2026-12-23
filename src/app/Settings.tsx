import { useState } from 'react';
import type { Plan } from '../shared/api.ts';
import { IconButton } from './parts.tsx';
import { lock, saveWeekStart } from './store.ts';
import { getTheme, setTheme, type Theme } from './theme.ts';

export function Settings({ plan, onBack }: { plan: Plan; onBack: () => void }) {
  const [theme, choose] = useState(getTheme);
  const installed = matchMedia('(display-mode: standalone)').matches;
  return (
    <main className="settings">
      <div className="bar"><IconButton icon="prev" label="Back to week" onClick={onBack} /><h1>Settings</h1></div>
      <div className="field">
        <label htmlFor="theme">Appearance</label>
        <select id="theme" value={theme} onChange={(e) => { const t = e.target.value as Theme; setTheme(t); choose(t); }}>
          <option value="dark">Dark</option><option value="light">Light</option><option value="device">Same as device</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="week">Week starts on</label>
        <select id="week" value={plan.settings.weekStart} onChange={(e) => void saveWeekStart(Number(e.target.value))}>
          <option value={0}>Sunday</option><option value={1}>Monday</option><option value={6}>Saturday</option>
        </select>
      </div>
      {!installed && (
        <div className="field"><div><strong>Install the app</strong><p>On Android, open the Chrome menu and choose Add to Home screen.</p></div></div>
      )}
      <div className="field">
        <div><strong>This device</strong><p>Locking removes the saved plan here and asks for your app key next time.</p></div>
        <button className="btn" onClick={() => void lock()}>Lock app</button>
      </div>
    </main>
  );
}

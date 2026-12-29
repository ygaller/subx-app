import { useEffect, useMemo, useState } from 'react';
import type { Plan } from '../shared/api.ts';
import { AlertSettings } from './AlertSettings.tsx';
import { AccountSettings } from './AccountSettings.tsx';
import { CalendarSettings } from './CalendarSettings.tsx';
import { HeartSettings } from './HeartSettings.tsx';
import { IconButton } from './parts.tsx';
import { RunSettings } from './RunSettings.tsx';
import { saveSettings } from './store.ts';
import { TrainingSettings } from './TrainingSettings.tsx';
import { getPalette, getTheme, type Palette, PALETTES, setPalette, setTheme, type Theme } from './theme.ts';

const DEVICE_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Every time zone by region, with its current difference from UTC. */
function zonesByRegion(current: string): [string, { zone: string; label: string }[]][] {
  const zones = [...new Set([...Intl.supportedValuesOf('timeZone'), DEVICE_ZONE, current])].sort();
  const regions = new Map<string, { zone: string; label: string }[]>();
  for (const zone of zones) {
    const [region, ...place] = zone.split('/');
    const offset = new Intl.DateTimeFormat('en', { timeZone: zone, timeZoneName: 'shortOffset' })
      .formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value.replace('GMT', 'UTC');
    const name = place.length ? region! : 'Other';
    regions.set(name, [...(regions.get(name) ?? []), { zone, label: `${(place.join(', ') || region!).replaceAll('_', ' ')} (${offset})` }]);
  }
  return [...regions];
}

export function Settings({ plan, local, section, onBack, onPrivacy }: { plan: Plan; /** Without an account, so without a coach. */ local: boolean; /** Where to start. */ section?: string; onBack: () => void; onPrivacy: () => void }) {
  const [theme, choose] = useState(getTheme);
  const [palette, choosePalette] = useState(getPalette);
  const zone = plan.settings.timeZone ?? DEVICE_ZONE;
  const regions = useMemo(() => zonesByRegion(zone), [zone]);
  const saveZone = (timeZone: string) => void saveSettings({ timeZone }, 'Time zone saved');
  useEffect(() => { if (section) document.getElementById(section)?.scrollIntoView(); }, [section]);
  const installed = matchMedia('(display-mode: standalone)').matches;
  return (
    <main className="settings">
      <div className="bar"><IconButton icon="prev" label="Back to week" onClick={onBack} /><h1>Settings</h1></div>
      {local ? <h2 className="group">Training</h2> : <><AlertSettings plan={plan} /><TrainingSettings plan={plan} /></>}
      <HeartSettings plan={plan} />
      <RunSettings local={local} />
      <h2 className="group">Display</h2>
      <div className="field">
        <label htmlFor="theme">Appearance</label>
        <select id="theme" value={theme} onChange={(e) => { const t = e.target.value as Theme; setTheme(t); choose(t); }}>
          <option value="dark">Dark</option><option value="light">Light</option><option value="device">Same as device</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="palette">Colors</label>
        <select id="palette" value={palette} onChange={(e) => { const p = e.target.value as Palette; setPalette(p); choosePalette(p); }}>
          {Object.entries(PALETTES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="week">Week starts on</label>
        <select id="week" value={plan.settings.weekStart} onChange={(e) => void saveSettings({ weekStart: Number(e.target.value) }, 'Week start saved')}>
          <option value={0}>Sunday</option><option value={1}>Monday</option><option value={6}>Saturday</option>
        </select>
      </div>
      <div className="field">
        <div><label htmlFor="zone">Time zone</label><p>Decides which day is today.{!local && ' Your workouts keep the coach’s dates.'}</p></div>
        <select id="zone" value={zone} onChange={(e) => saveZone(e.target.value)}>
          {regions.map(([region, zones]) => (
            <optgroup key={region} label={region}>{zones.map((z) => <option key={z.zone} value={z.zone}>{z.label}</option>)}</optgroup>
          ))}
        </select>
        {zone !== DEVICE_ZONE && <button className="btn" onClick={() => saveZone(DEVICE_ZONE)}>Use this device’s time zone</button>}
      </div>
      {!local && <><h2 className="group">Calendar</h2><CalendarSettings /></>}
      <AccountSettings local={local} onPrivacy={onPrivacy} />
      {!installed && (
        <div className="field"><div><strong>Install the app</strong><p>On Android, open the Chrome menu and choose Add to Home screen. On an iPhone, choose Share, then Add to Home Screen.</p>{local && <p>This also makes it less likely that the browser deletes your runs. On an iPhone the installed app starts empty, so save a backup first and restore it there.</p>}</div></div>
      )}
    </main>
  );
}

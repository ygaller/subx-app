import type { ReactNode } from 'react';
import type { WorkoutContent } from '../shared/plan.ts';
import { splitNumbers } from '../shared/bidi.ts';
import { barHeight, effort, flatten, stepMeters } from '../shared/format.ts';

const ICONS = {
  prev: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  tick: 'M5 12.5l4.5 4.5L19 7.5',
  sync: 'M20 11a8 8 0 0 0-14.5-4L3 9.5M3 4v5.5h5.5M4 13a8 8 0 0 0 14.5 4l2.5-2.5M21 20v-5.5h-5.5',
  flag: 'M6 21V4M6 4h12l-3 4.5 3 4.5H6',
  watch: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10M9 7.5L9.5 3h5l.5 4.5M9 16.5l.5 4.5h5l.5-4.5M12 10v2l1.5 1',
  zoomIn: 'M5 12h14M12 5v14',
  zoomOut: 'M5 12h14',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
};

export const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>
);

export function IconButton({ icon, label, ...rest }: { icon: keyof typeof ICONS; label: string; onClick: () => void; disabled?: boolean; className?: string }) {
  return <button {...rest} className={`plain icon ${rest.className ?? ''}`} aria-label={label}><Icon name={icon} /></button>;
}

/** Numbers keep their reading order inside Hebrew. */
export const Mixed = ({ text }: { text: string }) =>
  splitNumbers(text).map((p, i) => (p.number ? <bdi key={i} className="num" dir="ltr">{p.text}</bdi> : p.text)) as ReactNode;

export const CoachText = ({ text }: { text: string }) => (
  <div className="coach">
    {text.split('\n').filter((line) => line.trim()).map((line, i) => <p key={i} dir="auto"><Mixed text={line} /></p>)}
  </div>
);

/** Effort over the workout. `scale` is the longest workout of the week, in meters; without it the chart fills the width. */
export function Profile({ steps, basePace, scale, height = scale ? 26 : 88 }: { steps: WorkoutContent['steps']; basePace: number; scale?: number; height?: number }) {
  const bars = flatten(steps).map((s) => ({ meters: Math.max(stepMeters(s, basePace).meters, 80), height: barHeight(s), effort: effort(s) }));
  if (!bars.length) return null;
  const total = bars.reduce((sum, b) => sum + b.meters, 0);
  const top = Math.max(...bars.map((b) => b.height));
  return (
    <div className="profile" aria-hidden="true" style={{ width: scale ? `${Math.min(100, (total / scale) * 100)}%` : '100%', height: (height * top) / 100 }}>
      {bars.map((b, i) => <i key={i} className={b.effort} style={{ flexGrow: b.meters, height: `${(b.height / top) * 100}%` }} />)}
    </div>
  );
}

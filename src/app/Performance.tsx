import { type KeyboardEvent, type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Plan, Race } from '../shared/api.ts';
import { findBasePace, formatDistance, raceDate } from '../shared/format.ts';
import { performance } from '../shared/performance.ts';
import { type PlacedRun, runCount } from '../shared/runs.ts';
import { chosenType, REASONS, RUN_TYPES, type RunType, runTypes, type Typed } from '../shared/runType.ts';
import { BUCKET, chooseLabels, clampView, dateMarks, dateOf, dayOf, type Distance, distanceAxis, distances, distancesIn, histogram, limitsOf, nearest, pan, type Period, periodFor, periodText, scoreAxis, startView, trend, type View, zoom } from '../shared/timeline.ts';
import { Icon, IconButton } from './parts.tsx';
import { raceDetails } from './Races.tsx';
import { RunFacts, RunLoader } from './Runs.tsx';
import { type AppState, checkRuns, chooseType } from './store.ts';

const TREND = 'trend-v1';
const DISTANCE = 'weekly-v1';
const PRESETS = [['3 months', 91], ['1 year', 365], ['All', null]] as const;
const SPACE = { left: 34, right: 10, top: 26, bottom: 26 };
/** Room on the right for the kilometres. */
const KM_SPACE = 40;
/** Pixels. Must match `.race-name` in the styles. */
const LONGEST_NAME = 130;
const NAME_FONT = '500 13px "Rubik Variable", "Noto Sans Hebrew", sans-serif';
const DRAG = 5;

type Picked = { kind: 'run' | 'race'; id: string };
type Scored = { run: PlacedRun; day: number; score: number; typed: Typed };
const TYPES = Object.keys(RUN_TYPES) as RunType[];

const canvas = document.createElement('canvas').getContext('2d')!;
function nameWidth(name: string) {
  canvas.font = NAME_FONT;
  return Math.min(LONGEST_NAME, Math.ceil(canvas.measureText(name).width) + 2);
}
const kmText = (km: number) => String(Number(km.toFixed(km < 100 ? 1 : 0)));
const monthAndYear = (day: number) => new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(dateOf(day)));

/** Above the line of its week or month, or below where there's no room. */
function DistanceTip({ block, period, middle, y, width }: { block: Distance; period: Period; middle: number; y: number; width: number }) {
  const tip = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => setSize({ width: tip.current!.offsetWidth, height: tip.current!.offsetHeight }), [block.day, block.end, block.km]);
  const left = Math.max(0, Math.min(middle - size.width / 2, width - size.width));
  const above = y - size.height - 10;
  return <div ref={tip} className="distance-tip" style={{ left, top: above < 0 ? y + 10 : above }}><b>{block.km ? formatDistance(block.km * 1000) : '0 km'}</b> {periodText(block, period)}</div>;
}

/** Runs as dots by date and score, with races as vertical lines. `blocks` are the weeks or months in view, and `most` their longest distance. */
function Graph({ points, blocks, period, most, races, view, limits, showTrend, picked, summary, onView, onPick, onWidth }: {
  points: Scored[]; blocks: Distance[]; period: Period; most: number; races: Race[]; view: View; limits: View; showTrend: boolean; picked: Picked | null; summary: string;
  onView: (change: (view: View) => View) => void; onPick: (picked: Picked | null, sure: boolean) => void; onWidth: (width: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const measure = () => { setSize({ width: box.current!.clientWidth, height: box.current!.clientHeight }); onWidth(box.current!.clientWidth); };
    const watch = new ResizeObserver(measure);
    watch.observe(box.current!);
    measure();
    return () => watch.disconnect();
  }, []);

  const width = Math.max(1, size.width - SPACE.left - (most ? KM_SPACE : SPACE.right));
  const height = Math.max(1, size.height - SPACE.top - SPACE.bottom);
  const perDay = width / (view.to - view.from);
  const x = (day: number) => (day - view.from) * perDay;

  // The trend comes from all runs, so moving the graph never changes it.
  const pieces = useMemo(() => trend(points), [points]);
  const shown = points.filter((p) => p.day >= view.from && p.day <= view.to);
  const scores = [...shown, ...pieces.flat().filter((p) => p.day >= view.from && p.day <= view.to)].map((p) => p.score);
  const axis = scores.length ? scoreAxis(scores) : null;
  const y = (score: number) => (axis ? height - ((score - axis.low) / (axis.high - axis.low)) * height : 0);

  // Kilometres have their own scale, on the right.
  const kmY = (km: number) => height - (km / most) * height;

  const dots = shown.map((p) => ({ x: x(p.day), y: y(p.score) }));
  const lines = races.map((r) => x(dayOf(r.date) + 0.5));
  const widths = useMemo(() => races.map((r) => nameWidth(r.name)), [races, size]);
  const names = chooseLabels(races.map((r, i) => ({ x: lines[i]!, width: widths[i]!, primary: r.primary })), width);
  const marks = dateMarks(view, Math.max(2, Math.floor(width / 60)));
  const chosen = picked?.kind === 'run' ? shown.findIndex((p) => p.run.id === picked.id) : -1;

  // The week or month under the mouse, or tapped. A day, so that it stays right when weeks become months.
  const [pointed, setPointed] = useState<number | null>(null);
  const blockAt = (day: number | null) => (most && day !== null ? blocks.find((b) => day >= b.day && day < b.end) : undefined);
  const block = blockAt(pointed);
  const point = (e: PointerEvent) => {
    const at = place(e).x;
    const day = at < 0 || at > width ? null : view.from + at / perDay;
    setPointed((old) => (blockAt(old) === blockAt(day) ? old : day));
  };

  // One finger or the mouse moves, two fingers zoom. Up and down still scrolls the page.
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(false);
  const place = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left - SPACE.left, y: e.clientY - r.top - SPACE.top };
  };
  const under = (e: PointerEvent): Picked | null => {
    const at = place(e);
    const found = nearest(dots, lines.map((l) => (l < 0 || l > width ? Infinity : l)), at.x, at.y);
    return found && { kind: found.kind, id: found.kind === 'run' ? shown[found.index]!.run.id : races[found.index]!.id };
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    moved.current = fingers.current.size > 0;
    fingers.current.set(e.pointerId, place(e));
  };
  const move = (e: PointerEvent) => {
    const before = fingers.current.get(e.pointerId);
    if (!before) { if (e.pointerType === 'mouse') { point(e); onPick(under(e), false); } return; }
    const now = place(e);
    if (!moved.current && Math.abs(now.x - before.x) < DRAG) return;
    moved.current = true;
    const other = [...fingers.current].find(([id]) => id !== e.pointerId)?.[1];
    fingers.current.set(e.pointerId, now);
    if (!other) return onView((v) => pan(v, limits, ((before.x - now.x) * (v.to - v.from)) / width));
    const apart = (a: { x: number; y: number }) => Math.max(20, Math.hypot(a.x - other.x, a.y - other.y));
    const [from, to] = [(before.x + other.x) / 2, (now.x + other.x) / 2];
    onView((v) => {
      const day = v.from + (from / width) * (v.to - v.from);
      const zoomed = zoom(v, limits, apart(before) / apart(now), day);
      return pan(zoomed, limits, ((from - to) * (zoomed.to - zoomed.from)) / width);
    });
  };
  const up = (e: PointerEvent) => {
    if (fingers.current.delete(e.pointerId) && !moved.current) { point(e); onPick(under(e), true); }
  };

  const wheel = useRef<(e: WheelEvent) => void>(() => {});
  useLayoutEffect(() => {
    wheel.current = (e) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 20 : 1;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return onView((v) => pan(v, limits, (e.deltaX * unit * (v.to - v.from)) / width));
      const at = Math.min(1, Math.max(0, place(e).x / width));
      // A pinch on a touchpad arrives as a wheel with Ctrl, in smaller steps.
      onView((v) => zoom(v, limits, Math.exp(e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.002)), v.from + at * (v.to - v.from)));
    };
  });
  // React's own wheel events can't stop the page from scrolling.
  useEffect(() => {
    const listen = (e: WheelEvent) => wheel.current(e);
    const el = box.current!;
    el.addEventListener('wheel', listen, { passive: false });
    return () => el.removeEventListener('wheel', listen);
  }, []);

  const key = (e: KeyboardEvent) => {
    const act: Record<string, (v: View) => View> = {
      ArrowLeft: (v) => pan(v, limits, -(v.to - v.from) / 4), ArrowRight: (v) => pan(v, limits, (v.to - v.from) / 4),
      '+': (v) => zoom(v, limits, 0.5), '=': (v) => zoom(v, limits, 0.5), '-': (v) => zoom(v, limits, 2),
    };
    if (!act[e.key] || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    onView(act[e.key]!);
  };

  const at = (n: number) => n.toFixed(1);
  // One path for all dots stays fast with thousands of them.
  const dot = dots.length > 400 ? 5 : 8;
  const paths = TYPES.map((type) => ({ type, path: '' }));
  dots.forEach((d, i) => {
    const { type } = shown[i]!.typed;
    const r = dot * 0.8;
    // Races are few, and matter most. Their shape also tells them apart without colors.
    paths[TYPES.indexOf(type)]!.path += type === 'race' ? `M${at(d.x)} ${at(d.y - r)}l${r} ${r}l${-r} ${r}l${-r} ${-r}z` : `M${at(d.x)} ${at(d.y)}h0`;
  });
  const distancePath = most ? blocks.map((b, i) => `${i ? 'L' : 'M'}${at(x(b.day))} ${at(kmY(b.km))}H${at(x(b.end))}`).join('') : '';
  return (
    <div ref={box} className="graph" tabIndex={0} role="group" aria-label={`Performance graph. ${summary}. Arrow keys move it, plus and minus zoom.`}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={(e) => fingers.current.delete(e.pointerId)} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setPointed(null); onPick(null, false); }} onKeyDown={key}>
      <svg width={size.width} height={size.height} aria-hidden="true">
        <clipPath id="plot"><rect x={-4} y={-6} width={width + 8} height={height + 12} /></clipPath>
        <g transform={`translate(${SPACE.left} ${SPACE.top})`}>
          {axis?.marks.map((m) => (
            <g key={m}><line className="hair" x2={width} y1={y(m)} y2={y(m)} /><text x={-8} y={y(m)} dy=".35em" textAnchor="end">{m}</text></g>
          ))}
          {most > 0 && <text x={width + 8} y={-14}>km</text>}
          {most > 0 && distanceAxis(most).map((km) => <text key={km} className="km-mark" x={width + 8} y={kmY(km)} dy=".35em">{kmText(km)}</text>)}
          {marks.map((m) => (
            <g key={m.day}><line className="hair" x1={x(m.day)} x2={x(m.day)} y1={height} y2={height + 5} /><text x={x(m.day)} y={height + 20} textAnchor={x(m.day) < 16 ? 'start' : x(m.day) > width - 16 ? 'end' : 'middle'}>{m.label}</text></g>
          ))}
          <g clipPath="url(#plot)">
            {races.map((r, i) => <line key={r.id} className={`race-line ${r.primary ? 'primary' : ''} ${picked?.id === r.id ? 'on' : ''}`} x1={lines[i]} x2={lines[i]} y1={-6} y2={height} />)}
            {distancePath && <path className="distance-line" d={distancePath} strokeWidth={perDay * 30 < 12 ? 1 : 2} />}
            {block && <path className="distance-line on" d={`M${at(x(block.day))} ${at(kmY(block.km))}H${at(x(block.end))}`} strokeWidth={6} />}
            <g className="ring" strokeWidth={dot + 3}>{paths.map(({ type, path }) => path && <path key={type} d={path} />)}</g>
            <g className="dots" strokeWidth={dot}>{paths.map(({ type, path }) => path && <path key={type} className={type} d={path} />)}</g>
            {showTrend && ['casing', 'trend'].map((c) => pieces.map((p) => <path key={`${c}${p[0]!.day}`} className={c} d={p.length > 1 ? `M${p.map((q) => `${at(x(q.day))} ${at(y(q.score))}`).join('L')}` : `M${at(x(p[0]!.day))} ${at(y(p[0]!.score))}h0`} />))}
          </g>
          {chosen >= 0 && <circle className="chosen" cx={dots[chosen]!.x} cy={dots[chosen]!.y} r={7} />}
        </g>
      </svg>
      {races.map((r, i) => names[i] != null && <bdi key={r.id} className={`race-name ${r.primary ? 'primary' : ''}`} style={{ left: SPACE.left + names[i]!, width: widths[i] }}>{r.name}</bdi>)}
      {block && <DistanceTip block={block} period={period} middle={SPACE.left + (Math.max(0, x(block.day)) + Math.min(width, x(block.end))) / 2} y={SPACE.top + kmY(block.km)} width={size.width} />}
      {!shown.length && <p className="empty">No scored runs in this period</p>}
    </div>
  );
}

const Key = ({ type }: { type: RunType }) => <i className={`type-key ${type}`} aria-hidden="true" />;

/** What the dots and the trend show. None chosen means all. */
function TypeFilter({ counts, chosen, onChange }: { counts: Map<RunType, number>; chosen: RunType[]; onChange: (chosen: RunType[]) => void }) {
  const press = (type: RunType) => onChange(chosen.includes(type) ? chosen.filter((t) => t !== type) : [...chosen, type]);
  return (
    <div className="types" role="group" aria-label="Types of runs">
      <button className="btn small" aria-pressed={!chosen.length} onClick={() => onChange([])}>All types</button>
      {TYPES.map((type) => (
        <button key={type} className="btn small" aria-pressed={chosen.includes(type)} onClick={() => press(type)}><Key type={type} />{RUN_TYPES[type]} <span className="count">{counts.get(type) ?? 0}</span></button>
      ))}
    </div>
  );
}

/** Choosing the type that the app found takes the runner's choice back. */
function TypeChoice({ run, typed, found, onChange }: { run: PlacedRun; typed: Typed; found: RunType; onChange: () => void }) {
  return (
    <p className="type-choice">
      <Key type={typed.type} />
      <select aria-label="Type of run" value={typed.type} onChange={(e) => { onChange(); chooseType(run, e.target.value === found ? null : (e.target.value as RunType)); }}>
        {TYPES.map((type) => <option key={type} value={type}>{RUN_TYPES[type]}</option>)}
      </select>
      <span className="sum">{REASONS[typed.from]}</span>
    </p>
  );
}

/** The number of weeks by distance. The current week is left out, as it isn't over. */
function Histogram({ weeks, today }: { weeks: Distance[]; today: string }) {
  const over = weeks.filter((w) => w.end <= dayOf(today));
  const buckets = histogram(over);
  const most = Math.max(...buckets.map((b) => b.count));
  // Many buckets leave no room to write every limit.
  const every = Math.ceil(buckets.length / 10);
  const plural = (n: number) => `${n} week${n === 1 ? '' : 's'}`;
  return (
    <section className="histogram" aria-labelledby="histogram">
      <h2 id="histogram">Weeks by distance</h2>
      <p className="sum">{over.length ? plural(over.length) : 'No full weeks in this period'}{over.length < weeks.length && ' · this week isn’t counted yet'}</p>
      {over.length > 0 && (
        <ol>
          {buckets.map(({ from, count }, i) => (
            <li key={from} aria-label={`${from} to ${from + BUCKET} km: ${plural(count)}`}>
              <div className="column" aria-hidden="true">{count > 0 && <><b>{count}</b><i style={{ height: `${(count / most) * 100}%` }} /></>}</div>
              {i % every === 0 && <span className="limit" aria-hidden="true">{from}</span>}
              {i === buckets.length - 1 && <span className="limit last" aria-hidden="true">{from + BUCKET} km</span>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function Performance({ state, runs, today, onBack, onWeek, onHeart, onImport }: {
  state: AppState; runs: PlacedRun[]; today: string; onBack: () => void; onWeek: (date: string) => void; onHeart: () => void; onImport: () => void;
}) {
  const { races, settings, workouts } = state.plan as Plan;
  const [range, setRange] = useState<{ days: number | null } | View>({ days: 365 });
  const [showTrend, setShowTrend] = useState(() => localStorage.getItem(TREND) !== 'off');
  const [showDistance, setShowDistance] = useState(() => localStorage.getItem(DISTANCE) !== 'off');
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [hover, setHover] = useState<Picked | null>(null);
  useEffect(checkRuns, []);

  const [only, setOnly] = useState<RunType[]>([]);
  const found = useMemo(() => runTypes(runs, { races, workouts, settings }, findBasePace(workouts)), [runs, races, workouts, settings]);
  const every = useMemo(() => runs.flatMap((run): Scored[] => {
    const score = performance(run, settings);
    const chosen = chosenType(run, state.types);
    return score === null ? [] : [{ run, day: run.local / 86_400, score, typed: chosen ? { type: chosen, from: 'you' } : found.get(run.id)! }];
  }), [runs, settings, found, state.types]);
  // The dots and the trend. Everything about distance counts all runs.
  const points = useMemo(() => (only.length ? every.filter((p) => only.includes(p.typed.type)) : every), [every, only]);
  const limits = useMemo(() => limitsOf(every.map((p) => p.run.date), races.map((r) => r.date), today), [every, races, today]);
  const first = every[0]?.run.date ?? today;
  const show = (r: typeof range): View => ('days' in r ? startView(r.days, limits, first, today) : clampView(r, limits));
  const view = show(range);
  const change = (act: (view: View) => View) => setRange((r) => act(show(r)));

  // Every run counts here, also those without a score.
  const all = useMemo(() => ({ week: distances(runs, 'week', today), month: distances(runs, 'month', today) }), [runs, today]);
  // Always with room for the kilometres, so that turning them on or off never changes the choice.
  const period = periodFor(view, Math.max(1, width - SPACE.left - KM_SPACE));
  const blocks = showDistance ? distancesIn(all[period], view) : [];
  const most = Math.max(0, ...blocks.map((b) => b.km));

  const visible = (day: number) => day >= view.from && day <= view.to;
  const shown = points.filter((p) => visible(p.day));
  const count = races.filter((r) => visible(dayOf(r.date) + 0.5)).length;
  const summary = [`${monthAndYear(view.from)} – ${monthAndYear(view.to)}`, runCount(shown.length).replace('No runs', 'No scored runs'), count && `${count} race${count === 1 ? '' : 's'}`, most > 0 && `up to ${kmText(most)}\u00a0km a ${period}`].filter(Boolean).join(' · ');

  const counts = new Map<RunType, number>();
  for (const p of every) if (visible(p.day)) counts.set(p.typed.type, (counts.get(p.typed.type) ?? 0) + 1);

  const look = hover ?? picked;
  const race = look?.kind === 'race' ? races.find((r) => r.id === look.id) : undefined;
  // Without a choice, the latest run in view.
  // One that was just given another type stays, even if that type isn't shown.
  const run = race ? undefined : (look && every.find((p) => p.run.id === look.id && visible(p.day))) ?? shown.at(-1);
  const before = run && points.findLast((p) => p.day < run.day);
  const after = run && points.find((p) => p.day > run.day);
  const step = (next: Scored) => {
    setPicked({ kind: 'run', id: next.run.id });
    setHover(null);
    if (!visible(next.day)) change((v) => pan(v, limits, next.day - (v.from + v.to) / 2));
  };
  const toggle = (key: string, set: (on: boolean) => void) => (on: boolean) => { localStorage.setItem(key, on ? 'on' : 'off'); set(on); };
  const half = (view.to - view.from) / 2;
  const everything = view.from <= limits.from && view.to >= limits.to;

  const ready = settings.restingHeartRate && settings.maxHeartRate;
  return (
    <main className="settings performance">
      <div className="bar"><IconButton icon="prev" label="Back" onClick={onBack} /><h1>Performance</h1></div>
      <RunLoader state={{ ...state, show: 'both' }} earliest={every.length > 0 && view.from <= dayOf(first)} onImport={onImport} />
      {!ready ? (
        <div className="none"><h2>Set your heart rates</h2><p>Performance compares your speed with how hard your heart worked. It needs your resting and maximum heart rate.</p><button className="btn main-btn" onClick={onHeart}>Set heart rates</button></div>
      ) : !every.length ? (
        <div className="none"><h2>No scored runs yet</h2><p>A run gets a score when it’s at least 15 minutes long and has a heart rate.</p></div>
      ) : (
        <>
          <div className="controls">
            <div className="switch" role="group" aria-label="Period">
              {PRESETS.map(([name, days]) => <button key={name} aria-pressed={'days' in range && range.days === days} onClick={() => setRange({ days })}>{name}</button>)}
            </div>
            <span className="nav">
              <IconButton icon="prev" label="Earlier" disabled={view.from <= limits.from} onClick={() => change((v) => pan(v, limits, -half))} />
              <IconButton icon="next" label="Later" disabled={view.to >= limits.to} onClick={() => change((v) => pan(v, limits, half))} />
              <IconButton icon="zoomOut" label="Zoom out" disabled={everything} onClick={() => change((v) => zoom(v, limits, 2))} />
              <IconButton icon="zoomIn" label="Zoom in" disabled={half <= 7.001} onClick={() => change((v) => zoom(v, limits, 0.5))} />
            </span>
          </div>
          <label className="check"><input type="checkbox" checked={showTrend} onChange={(e) => toggle(TREND, setShowTrend)(e.target.checked)} /><i className="line-key" aria-hidden="true" />6-week trend</label>
          <label className="check"><input type="checkbox" checked={showDistance} onChange={(e) => toggle(DISTANCE, setShowDistance)(e.target.checked)} /><i className="line-key distance" aria-hidden="true" />{period === 'week' ? 'Weekly' : 'Monthly'} distance</label>
          <p className="sum" aria-live="polite">{summary}</p>
          <Graph points={points} blocks={blocks} period={period} most={most} races={races} view={view} limits={limits} showTrend={showTrend} summary={summary}
            picked={race ? { kind: 'race', id: race.id } : run ? { kind: 'run', id: run.run.id } : null}
            onView={change} onWidth={setWidth} onPick={(p, sure) => { if (sure) { setPicked(p); setHover(null); } else if (p?.id !== hover?.id) setHover(p); }} />
          <TypeFilter counts={counts} chosen={only} onChange={(types) => { setOnly(types); setPicked(null); setHover(null); }} />
          <section className="about" aria-label="Selected">
            {race && <><h2><Icon name="flag" /> <bdi>{race.name}</bdi></h2><p className="sum">{race.primary ? 'Primary race · ' : ''}{raceDetails(race, today)}</p></>}
            {run && <><h2><bdi>{run.run.name || 'Run'}</bdi></h2><p className="sum">{raceDate(run.run.date)}</p><p><RunFacts run={run.run} settings={settings} /></p><TypeChoice run={run.run} typed={run.typed} found={found.get(run.run.id)!.type} onChange={() => setPicked({ kind: 'run', id: run.run.id })} /></>}
            <div className="nav">
              {(race || run) && <button className="btn" onClick={() => onWeek(race?.date ?? run!.run.date)}>Open week</button>}
              {run && <button className="btn" disabled={!before} onClick={() => step(before!)}>Earlier run</button>}
              {run && <button className="btn" disabled={!after} onClick={() => step(after!)}>Later run</button>}
            </div>
          </section>
          <Histogram weeks={distancesIn(all.week, view)} today={today} />
        </>
      )}
    </main>
  );
}

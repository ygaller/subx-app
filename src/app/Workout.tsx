import { useEffect, useRef, useState } from 'react';
import type { Plan, PlanWorkout } from '../shared/api.ts';
import { addDays, weekStart } from '../shared/dates.ts';
import { dayNumber, describeChange, effort, findBasePace, flatten, stepName, stepText, summarize, totalText, weekday } from '../shared/format.ts';
import { loadText } from '../shared/load.ts';
import type { Step } from '../shared/plan.ts';
import { CoachText, IconButton, Mixed, Profile } from './parts.tsx';
import { markSeen, moveTo, notify, sendToGarmin, setDone } from './store.ts';
import { when } from './time.ts';
import { dayOf } from './Week.tsx';

const EFFORTS = { easy: 'Easy', steady: 'Steady', hard: 'Hard', rest: 'Recovery' };

function StepRow({ step }: { step: Step }) {
  const text = stepText(step);
  return (
    <li className="step">
      <i className={effort(step)} />
      <div>
        <div className="what">{stepName(step)}</div>
        <div className="long">{text.duration}</div>
        {step.note && <div dir="auto"><Mixed text={step.note} /></div>}
      </div>
      <div className="target">{text.target}{text.unit && <span className="unit">{text.unit}</span>}</div>
    </li>
  );
}

function Change({ w, now }: { w: PlanWorkout; now: number }) {
  const { before, at } = w.change!;
  return (
    <section className="change">
      <h3>Your coach {before ? 'changed' : 'added'} this {when(at, now)}</h3>
      {before && describeChange(before, w).map((line) => (
        <dl key={line.label}>
          <dt className="part">{line.label}</dt>
          <dt>Before</dt><dd><CoachText text={line.before} /></dd>
          <dt>Now</dt><dd>{line.label === 'Note' && w.notes ? 'Shown below' : <CoachText text={line.after} />}</dd>
        </dl>
      ))}
      <button className="plain" onClick={() => void markSeen(w.key, at)}>Got it</button>
    </section>
  );
}

function MoveDialog({ w, plan, onClose }: { w: PlanWorkout; plan: Plan; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const first = weekStart(w.date, plan.settings.weekStart);
  useEffect(() => {
    ref.current!.showModal();
    ref.current!.querySelector<HTMLElement>('[aria-pressed=true]')?.focus();
  }, []);
  const choose = (day: string) => {
    moveTo(w.key, day === w.date ? null : day);
    notify(`Moved to ${weekday(day)}`);
    onClose();
  };
  return (
    <dialog ref={ref} aria-labelledby="move-title" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()}>
      <h2 id="move-title">Move <bdi>{w.name || 'workout'}</bdi></h2>
      <p className="sum">Only changes your view. Your coach’s plan stays the same.</p>
      <div className="days">
        {Array.from({ length: 7 }, (_, i) => addDays(first, i)).map((day) => {
          const others = plan.workouts.filter((o) => o.key !== w.key && dayOf(o) === day);
          return (
            <button key={day} aria-pressed={day === dayOf(w)} onClick={() => choose(day)}>
              <span>{weekday(day)} {dayNumber(day)}</span>
              <small>{day === w.date ? 'Coach’s day' : others.map((o) => <bdi key={o.key}>{o.name || 'Workout'} </bdi>)}</small>
            </button>
          );
        })}
      </div>
      <button className="btn" onClick={onClose}>Cancel</button>
    </dialog>
  );
}

export function Workout({ w, plan, now, from, offline, sending, onBack }: { w: PlanWorkout; plan: Plan; now: number; from: 'week' | 'month'; offline: boolean; sending: string | null; onBack: () => void }) {
  const [moving, setMoving] = useState(false);
  const basePace = findBasePace(plan.workouts);
  const day = dayOf(w);
  const totals = [w.steps.length > 1 && totalText(w.steps, basePace), loadText([w], plan.settings.thresholdPace)].filter(Boolean).join(' · ');
  const { garmin } = w;
  const garminNote = sending === w.key ? 'Sending. This can take up to a minute.'
    : offline ? 'Connect to the internet to send to Garmin.'
    : garmin?.changed ? 'Your coach changed this after you sent it. Send it again to update your watch.'
    : garmin?.result === 'unknown' ? `Sub-x didn’t confirm the send ${when(garmin.at, now)}. Check your watch.`
    : garmin ? `Sent to Garmin ${when(garmin.at, now)}` : '';
  const sendFirst = !w.done && (!garmin || garmin.changed);
  const used = [...new Set(flatten(w.steps).map(effort))];
  return (
    <article className="detail">
      <div className="bar">
        <IconButton icon="prev" label={`Back to ${from}`} onClick={onBack} />
        <span>{weekday(day)} {dayNumber(day)}</span>
      </div>
      {w.movedTo && (
        <div className="restore">
          <span>Coach planned {weekday(w.date)}</span>
          <button className="btn" onClick={() => { moveTo(w.key, null); notify(`Back on ${weekday(w.date)}, the coach’s day`); }}>Restore coach’s day</button>
        </div>
      )}
      <h2 dir="auto">{w.name || 'Workout'}</h2>
      <p className="sum"><Mixed text={summarize(w.steps)} /></p>
      {totals && <p className="sum">{totals}</p>}
      {w.change && <Change w={w} now={now} />}
      <Profile steps={w.steps} basePace={basePace} />
      <div className="key">{used.map((e) => <span key={e}><i className={e} />{EFFORTS[e]}</span>)}</div>
      {w.notes && <CoachText text={w.notes} />}
      <ul className="steps">
        {w.steps.map((s, i) => s.kind === 'step' ? <StepRow key={i} step={s} /> : (
          <li key={i} className="set"><strong>{s.times} ×</strong><ul>{s.steps.map((x, j) => <StepRow key={j} step={x} />)}</ul></li>
        ))}
      </ul>
      <div className="acts">
        {garminNote && <p className="sent">{garminNote}</p>}
        <button className={`btn ${sendFirst ? 'main-btn' : ''}`} disabled={offline || Boolean(sending) || !w.steps.length} onClick={() => void sendToGarmin(w.key)}>
          {sending === w.key ? 'Sending…' : garmin ? 'Send again' : 'Send to Garmin'}
        </button>
        <button className={`btn ${w.done || sendFirst ? '' : 'main-btn'}`} onClick={() => setDone(w.key, !w.done)}>{w.done ? 'Mark as not done' : 'Done'}</button>
        <button className="btn" onClick={() => setMoving(true)}>Move day</button>
      </div>
      {moving && <MoveDialog w={w} plan={plan} onClose={() => setMoving(false)} />}
    </article>
  );
}

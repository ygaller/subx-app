import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { localDate, monthStart, weekStart } from '../shared/dates.ts';
import { Month } from './Month.tsx';
import { Races } from './Races.tsx';
import { Settings } from './Settings.tsx';
import { Privacy } from './Privacy.tsx';
import { SignIn } from './SignIn.tsx';
import { getState, open, subscribe } from './store.ts';
import { inWeek, Week } from './Week.tsx';
import { Workout } from './Workout.tsx';

const readHash = () => decodeURIComponent(location.hash.slice(1));

/** Screens live in the address, so Android's back button works. */
function useRoute() {
  const [route, setRoute] = useState(readHash);
  const inside = useRef(false);
  useEffect(() => {
    const change = () => setRoute(readHash());
    addEventListener('hashchange', change);
    return () => removeEventListener('hashchange', change);
  }, []);
  return {
    route,
    go: (to: string) => { inside.current = true; location.hash = encodeURIComponent(to); },
    replace: (to: string) => { history.replaceState(null, '', `#${encodeURIComponent(to)}`); setRoute(to); },
    back: () => {
      if (inside.current) { inside.current = false; history.back(); } else location.hash = '';
    },
  };
}

function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

const wide = matchMedia('(min-width: 900px)');
const useWide = () => useSyncExternalStore((f) => { wide.addEventListener('change', f); return () => wide.removeEventListener('change', f); }, () => wide.matches);

export function App() {
  const state = useSyncExternalStore(subscribe, getState);
  const { plan, phase } = state;
  const { route, go, replace, back } = useRoute();
  const now = useNow();
  const isWide = useWide();
  const [week, setWeek] = useState<string | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [from, setFrom] = useState<'week' | 'month'>('week');
  const listScroll = useRef(0);
  const showDetail = route.startsWith('workout/');

  useLayoutEffect(() => {
    if (!isWide) scrollTo(0, showDetail || ['settings', 'privacy', 'races'].includes(route) ? 0 : listScroll.current);
  }, [route, showDetail, isWide]);

  // Notifications link to a week. Show it, then behave like the normal home screen.
  useEffect(() => {
    const linked = /^week\/(\d{4}-\d{2}-\d{2})$/.exec(route)?.[1];
    if (!linked) return;
    setWeek(linked);
    replace('');
  }, [route]);

  // A link to a workout must win over the week that was open before.
  useEffect(() => {
    const linked = showDetail && plan?.workouts.find((w) => w.key === route.slice('workout/'.length));
    if (linked) setWeek(linked.date);
  }, [route, showDetail]);


  if (route === 'privacy') return <Privacy onBack={back} />;
  if (phase === 'signed-out') return <SignIn told={state.told} />;
  if (!plan) {
    return state.offline
      ? <main className="gate"><h1>You’re offline</h1><p>There’s no saved plan on this device yet. Connect to the internet to load it.</p><button className="btn" onClick={() => void open()}>Try again</button></main>
      : <main className="gate" aria-busy="true"><p>Loading your plan…</p></main>;
  }

  const notice = <div className="notice" role="status">{state.notice}</div>;
  if (route === 'settings') return <><Settings plan={plan} onBack={back} onPrivacy={() => go('privacy')} />{notice}</>;

  const today = localDate(new Date(now), plan.settings.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone);
  if (route === 'races') return <><Races plan={plan} today={today} onBack={back} />{notice}</>;
  const settings = () => { listScroll.current = scrollY; go('settings'); };
  const races = () => { listScroll.current = scrollY; go('races'); };
  if (route === 'month') {
    return (
      <>
        <Month state={state} month={month ?? monthStart(today)} today={today} now={now} selected={day} onRaces={races} onSettings={settings}
          onMonth={(m) => { setMonth(m); setDay(null); }} onSelect={setDay}
          onOpen={(w) => { listScroll.current = scrollY; setWeek(w.date); setFrom('month'); go(`workout/${w.key}`); }}
          onWeek={() => { listScroll.current = 0; setFrom('week'); go(''); }} />
        {notice}
      </>
    );
  }
  const opened = showDetail ? plan.workouts.find((w) => w.key === route.slice('workout/'.length)) : undefined;
  const first = week ? weekStart(week, plan.settings.weekStart) : weekStart(opened?.date ?? today, plan.settings.weekStart);
  const workouts = inWeek(plan, first);
  const shown = (opened && workouts.includes(opened) ? opened : undefined) ?? workouts.find((w) => !w.done) ?? workouts[0];

  const openWorkout = (key: string) => {
    listScroll.current = scrollY;
    setFrom('week');
    if (isWide) replace(`workout/${key}`); else go(`workout/${key}`);
  };
  return (
    <div className={`panes ${opened ? 'show-detail' : ''}`}>
      <main className="pane-list">
        <Week state={state} first={first} today={today} now={now} selected={isWide ? shown?.key : undefined} onWeek={setWeek} onOpen={openWorkout} onMonth={() => { listScroll.current = 0; go('month'); }} onRaces={races} onSettings={settings} />
      </main>
      <section className="pane-detail" aria-label="Workout">
        {shown && <Workout key={shown.key} w={shown} plan={plan} now={now} from={from} offline={state.offline} sending={state.sending} onBack={back} />}
      </section>
      {notice}
    </div>
  );
}

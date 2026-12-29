import { type FormEvent, useState } from 'react';
import { BackupFile, GarminFile, GarminSteps } from './GarminFile.tsx';
import { type AppState, enter, hasRuns, removeKept, startWithBackup, startWithFile, useKept } from './store.ts';

const IPHONE = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const INSTALLED = matchMedia('(display-mode: standalone)').matches;

function SubX() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    setError('');
    const problem = await enter(String(data.get('email')).trim(), String(data.get('password')));
    if (!problem) return;
    form.querySelector<HTMLInputElement>('#password')!.value = '';
    setError(problem);
    setBusy(false);
  };
  return (
    <>
      <p className="promise">Your password goes directly to sub-x’s sign-in service, run by Google. This app never stores it.</p>
      <form onSubmit={(e) => void submit(e)}>
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" autoComplete="username" required aria-describedby="error" />
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required aria-describedby="error" />
        <p id="error" className="error" role="alert">{error}</p>
        <button className="btn main-btn" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </>
  );
}

function NoAccount() {
  return (
    <>
      <p>See your runs in a calendar and how your performance changes. Everything stays on this device, and nothing is sent anywhere.</p>
      {IPHONE && !INSTALLED && (
        <p className="told">On an iPhone or iPad, first add this app to your Home Screen: choose Share, then Add to Home Screen. Open it from there and import your file. Safari can delete the data of sites you haven’t visited for a week, and the app on the Home Screen doesn’t see what you import here.</p>
      )}
      <h2>On a computer, export your runs</h2>
      <GarminSteps />
      <div className="file"><GarminFile main onFile={startWithFile} /></div>
      <h2>Already have a backup?</h2>
      <p>Save one in Settings on the device that has your runs, then open it here.</p>
      <div className="file"><BackupFile onFile={startWithBackup} /></div>
    </>
  );
}

/** What stayed after signing out, or after a session ended. */
function Kept({ state }: { state: AppState }) {
  const [asking, setAsking] = useState(false);
  const some = state.runs.runs.length + state.runs.imported.length > 0;
  return (
    <section className="kept" aria-label="Runs on this device">
      <p><strong>{some ? 'Your runs are still on this device.' : 'The types you chose are still on this device.'}</strong> They come back when you sign in with the same account. If you use them without one, they can’t be added to an account yet.</p>
      {asking ? (
        <>
          <p>Remove them from this device? This can’t be undone.</p>
          <div className="nav"><button className="btn danger" onClick={removeKept}>Yes, remove them</button><button className="btn" onClick={() => setAsking(false)}>Keep them</button></div>
        </>
      ) : (
        <div className="nav"><button className="btn" onClick={useKept}>Use them without an account</button><button className="btn" onClick={() => setAsking(true)}>Remove them</button></div>
      )}
    </section>
  );
}

export function SignIn({ state }: { state: AppState }) {
  const kept = hasRuns(state);
  const [way, setWay] = useState<'choose' | 'sub-x' | 'file'>(state.told || kept ? 'sub-x' : 'choose');
  const told = state.told && <p className="told" role="status">{state.told}</p>;
  const title = { choose: 'Your training and your runs', 'sub-x': 'Sign in with your sub-x account', file: 'Use your Garmin file' }[way];
  return (
    <main className={`gate sign-in ${way}`}>
      <h1>{title}</h1>
      {told}
      {way === 'choose' && (
        <div className="ways">
          <button className="btn" onClick={() => setWay('sub-x')}><strong>Sign in with sub-x</strong><span>Your coach’s plan, together with your runs</span></button>
          <button className="btn" onClick={() => setWay('file')}><strong>Use my Garmin file</strong><span>Your runs and performance, without an account</span></button>
        </div>
      )}
      {way === 'sub-x' && <SubX />}
      {way === 'file' && <NoAccount />}
      {kept && way !== 'file' && <Kept state={state} />}
      {way !== 'choose' && !kept && <button className="plain text" onClick={() => setWay('choose')}>Other ways to start</button>}
      <p className="foot">This is an unofficial app. <a href="#privacy">What this app stores</a></p>
    </main>
  );
}

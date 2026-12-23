import { type FormEvent, useState } from 'react';
import { unlock } from './store.ts';

export function Unlock() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const key = String(new FormData(e.currentTarget).get('key'));
    setBusy(true);
    setError(await unlock(key.trim()));
    setBusy(false);
  };
  return (
    <main className="gate">
      <h1>Unlock your training week</h1>
      <p>Enter the app key from your password manager. This device stays unlocked for a year.</p>
      <form onSubmit={submit}>
        <input className="hidden" name="username" autoComplete="username" defaultValue="Training week" tabIndex={-1} aria-hidden="true" />
        <label htmlFor="key">App key</label>
        <input id="key" name="key" type="password" autoComplete="current-password" required autoFocus aria-describedby="error" />
        <p id="error" className="error" role="alert">{error}</p>
        <button className="btn main-btn" disabled={busy}>{busy ? 'Unlocking…' : 'Unlock'}</button>
      </form>
    </main>
  );
}

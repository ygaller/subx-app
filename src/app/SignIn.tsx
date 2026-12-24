import { type FormEvent, useState } from 'react';
import { enter } from './store.ts';

export function SignIn({ told }: { told: string }) {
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
    <main className="gate sign-in">
      <h1>Sign in with your sub-x account</h1>
      {told && <p className="told" role="status">{told}</p>}
      <p className="promise">Your password goes directly to sub-x’s sign-in service, run by Google. This app never stores it.</p>
      <form onSubmit={(e) => void submit(e)}>
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" autoComplete="username" required aria-describedby="error" />
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required aria-describedby="error" />
        <p id="error" className="error" role="alert">{error}</p>
        <button className="btn main-btn" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <p className="foot">This is an unofficial app. <a href="#privacy">What this app stores</a></p>
    </main>
  );
}

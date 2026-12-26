import { useRef, useState } from 'react';
import { deleteData, signOut } from './store.ts';

export function AccountSettings({ onPrivacy }: { onPrivacy: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    await task();
    dialog.current?.close();
    setBusy(false);
  };
  const ask = () => {
    dialog.current!.showModal();
    // The browser would start on the delete button.
    keep.current!.focus();
  };
  return (
    <>
      <h2 className="group">Your account and data</h2>
      <div className="field">
        <div><strong>What this app stores</strong><p>Our server keeps your training plan, but never your password or Garmin data. Garmin runs stay on your device.</p></div>
        <button className="btn" onClick={onPrivacy}>Read more</button>
      </div>
      <div className="field">
        <div><strong>Sign out</strong><p>Removes the saved plan and Garmin runs, and turns off notifications on this device. Your ticks and moved days are kept for when you sign in again. Garmin runs must be loaded and imported again.</p></div>
        <button className="btn" disabled={busy} onClick={() => void run(signOut)}>Sign out</button>
      </div>
      <div className="field">
        <div><strong>Delete my data</strong><p>Removes everything this app stores about you.</p></div>
        <button className="btn danger" onClick={ask}>Delete my data</button>
      </div>
      <dialog ref={dialog} aria-labelledby="delete-title">
        <h2 id="delete-title">Delete your data from this app?</h2>
        <p>This deletes your saved plan, ticks, moved days, races and settings, and the Garmin runs on this device. It stops your calendar link, and signs you out. It can’t be undone.</p>
        <p>Your sub-x account and your coach’s plan aren’t affected.</p>
        <div className="nav">
          <button className="btn danger" disabled={busy} onClick={() => void run(deleteData)}>Delete my data</button>
          <button ref={keep} className="btn" onClick={() => dialog.current!.close()}>Keep my data</button>
        </div>
      </dialog>
    </>
  );
}

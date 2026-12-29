import { type RefObject, useRef, useState } from 'react';
import { deleteData, deleteLocal, getState, hasRuns, signOut } from './store.ts';

/** The browser would start on the first button, which removes something. */
const ask = (dialog: RefObject<HTMLDialogElement | null>, safe: RefObject<HTMLButtonElement | null>) => {
  dialog.current!.showModal();
  safe.current!.focus();
};

export function AccountSettings({ local, onPrivacy }: { local: boolean; onPrivacy: () => void }) {
  const [deleting, leaving] = [useRef<HTMLDialogElement>(null), useRef<HTMLDialogElement>(null)];
  const [keep, stay] = [useRef<HTMLButtonElement>(null), useRef<HTMLButtonElement>(null)];
  const [busy, setBusy] = useState(false);
  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    await task();
    deleting.current?.close();
    leaving.current?.close();
    setBusy(false);
  };
  return (
    <>
      <h2 className="group">{local ? 'Your data' : 'Your account and data'}</h2>
      <div className="field">
        <div><strong>What this app stores</strong><p>{local ? 'Everything is on this device only. Our server has nothing about you.' : 'Our server keeps your training plan, but never your password or Garmin data. Garmin runs stay on your device.'}</p></div>
        <button className="btn" onClick={onPrivacy}>Read more</button>
      </div>
      {!local && (
        <div className="field">
          <div><strong>Sign out</strong><p>Removes the saved plan and turns off notifications on this device. Your ticks and moved days are kept for when you sign in again. If this device has Garmin runs, you choose whether they stay.</p></div>
          <button className="btn" disabled={busy} onClick={() => (hasRuns(getState()) ? ask(leaving, stay) : void run(() => signOut(false)))}>Sign out</button>
        </div>
      )}
      <div className="field">
        <div><strong>Delete my data</strong><p>{local ? 'Removes your runs, races and settings from this device. You can’t add a sub-x account to them yet, so save a backup and delete them here before you sign in to one.' : 'Removes everything this app stores about you.'}</p></div>
        <button className="btn danger" onClick={() => ask(deleting, keep)}>Delete my data</button>
      </div>
      <dialog ref={leaving} aria-labelledby="leave-title">
        <h2 id="leave-title">Keep your runs on this device?</h2>
        <p>If you keep them, your runs, the types you chose and your races are here when you sign in again. Anyone who uses this device can see them.</p>
        <p>If you remove them, runs from sub-x can be loaded again, but imported runs and the types you chose can’t, unless you have a backup.</p>
        <div className="nav">
          <button ref={stay} className="btn main-btn" disabled={busy} onClick={() => void run(() => signOut(true))}>Sign out and keep them</button>
          <button className="btn danger" disabled={busy} onClick={() => void run(() => signOut(false))}>Sign out and remove them</button>
          <button className="btn" onClick={() => leaving.current!.close()}>Cancel</button>
        </div>
      </dialog>
      <dialog ref={deleting} aria-labelledby="delete-title">
        <h2 id="delete-title">Delete your data from this app?</h2>
        {local ? <p>This deletes your runs, the types you chose, your races and your settings from this device. There is no other copy unless you saved a backup. It can’t be undone.</p> : (
          <>
            <p>This deletes your saved plan, ticks, moved days, races and settings, and the Garmin runs on this device. It stops your calendar link, and signs you out. It can’t be undone.</p>
            <p>Runs on your other devices stay there until you remove them. Your sub-x account and your coach’s plan aren’t affected.</p>
          </>
        )}
        <div className="nav">
          <button className="btn danger" disabled={busy} onClick={() => void run(local ? deleteLocal : deleteData)}>Delete my data</button>
          <button ref={keep} className="btn" onClick={() => deleting.current!.close()}>Keep my data</button>
        </div>
      </dialog>
    </>
  );
}

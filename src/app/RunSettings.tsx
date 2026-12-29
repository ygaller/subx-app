import { BackupFile, GarminFile, GarminSteps } from './GarminFile.tsx';
import { importRuns, restoreBackup, saveBackup } from './store.ts';

export function RunSettings({ local }: { local: boolean }) {
  return (
    <>
      <h2 className="group" id="import">Garmin runs</h2>
      <div className="field">
        <div>
          <strong>{local ? 'Import runs' : 'Import older runs'}</strong>
          <p>{local ? 'To add new runs, export a new file. Runs that are already here aren’t added twice. On a computer:' : 'For runs from before you connected Garmin to sub-x. On a computer:'}</p>
          <GarminSteps />
          <p>The file is read on this device and isn’t sent anywhere. {local ? 'To see these runs on your phone too, use a backup.' : 'Import it on each device where you want these runs.'}</p>
        </div>
        <GarminFile onFile={importRuns} />
      </div>
      <div className="field">
        <div>
          <strong>Backup</strong>
          <p>One file with your runs, the types you chose, your races and your heart rates. Use it to move them to another device, or in case this browser’s data is cleared. Anyone who has the file can read it.</p>
          {!local && <p>Restoring here adds runs and their types. Your races and heart rates come from your account.</p>}
        </div>
        <div className="nav">
          <button className="btn" onClick={saveBackup}>Save a backup</button>
          <BackupFile onFile={restoreBackup} />
        </div>
      </div>
    </>
  );
}

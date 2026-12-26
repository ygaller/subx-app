import { useRef, useState } from 'react';
import { importRuns } from './store.ts';

export function RunSettings() {
  const input = useRef<HTMLInputElement>(null);
  const [unit, setUnit] = useState<'km' | 'mi'>('km');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ problem: string } | { done: string } | null>(null);

  const read = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setResult(await importRuns(file, unit));
    setBusy(false);
    // So that choosing the same file again is noticed.
    input.current!.value = '';
  };
  return (
    <>
      <h2 className="group" id="import">Garmin runs</h2>
      <div className="field">
        <div>
          <strong>Import older runs</strong>
          <p>For runs from before you connected Garmin to sub-x. On a computer:</p>
          <ol>
            <li>Open Garmin Connect’s website, with its language set to English.</li>
            <li>Go to Activities, then All Activities, and choose Running.</li>
            <li>Scroll down until your oldest run shows. Only runs that are listed are exported.</li>
            <li>Choose Export CSV, then choose that file here.</li>
          </ol>
          <p>The file is read on this device and isn’t sent anywhere. Import it on each device where you want these runs.</p>
        </div>
        <label className="unit">Distances in <select value={unit} onChange={(e) => setUnit(e.target.value as 'km' | 'mi')}><option value="km">kilometers</option><option value="mi">miles</option></select></label>
        <input ref={input} type="file" accept=".csv,text/csv" hidden aria-label="Garmin file" onChange={(e) => void read(e.target.files?.[0])} />
        <button className="btn" disabled={busy} onClick={() => input.current!.click()}>{busy ? 'Reading…' : 'Choose file'}</button>
        <p className={result && 'problem' in result ? 'error' : 'result'} role="alert">{result && ('problem' in result ? result.problem : result.done)}</p>
      </div>
    </>
  );
}

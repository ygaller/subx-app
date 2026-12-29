import { useRef, useState } from 'react';

export type Outcome = { problem: string } | { done: string };

/** A button that opens a file, and what came of it. */
export function FileButton({ label, name, accept, main, onFile }: { label: string; /** For the hidden field. */ name: string; accept: string; main?: boolean; onFile: (file: File) => Promise<Outcome> }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Outcome | null>(null);
  const read = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setResult(await onFile(file));
    setBusy(false);
    // So that choosing the same file again is noticed. The first import leaves this screen.
    if (input.current) input.current.value = '';
  };
  return (
    <>
      <input ref={input} type="file" accept={accept} hidden aria-label={name} onChange={(e) => void read(e.target.files?.[0])} />
      <button type="button" className={`btn ${main ? 'main-btn' : ''}`} disabled={busy} onClick={() => input.current!.click()}>{busy ? 'Reading…' : label}</button>
      <p className={result && 'problem' in result ? 'error' : 'result'} role="alert">{result && ('problem' in result ? result.problem : result.done)}</p>
    </>
  );
}

export const GarminSteps = () => (
  <ol>
    <li>Open Garmin Connect’s website, with its language set to English.</li>
    <li>Go to Activities, then All Activities, and choose Running.</li>
    <li>Scroll down until your oldest run shows. Only runs that are listed are exported.</li>
    <li>Choose Export CSV, then choose that file here.</li>
  </ol>
);

export function GarminFile({ main, onFile }: { main?: boolean; onFile: (file: File, unit: 'km' | 'mi') => Promise<Outcome> }) {
  const [unit, setUnit] = useState<'km' | 'mi'>('km');
  return (
    <>
      <label className="unit">Distances in <select value={unit} onChange={(e) => setUnit(e.target.value as 'km' | 'mi')}><option value="km">kilometers</option><option value="mi">miles</option></select></label>
      <FileButton label="Choose file" name="Garmin file" accept=".csv,text/csv" main={main} onFile={(file) => onFile(file, unit)} />
    </>
  );
}

export const BackupFile = ({ onFile }: { onFile: (file: File) => Promise<Outcome> }) =>
  <FileButton label="Restore a backup" name="Backup file" accept=".json,application/json" onFile={onFile} />;

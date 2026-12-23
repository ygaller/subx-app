import { plan } from './plan.ts';

const q = (v: string | null) => (v === null ? 'NULL' : `'${v.replaceAll("'", "''")}'`);
const lines = plan.workouts.flatMap((w) => [
  `INSERT INTO workouts (key, subx_id, date, content) VALUES (${q(w.key)}, ${q(w.key)}, ${q(w.date)}, ${q(JSON.stringify({ name: w.name, notes: w.notes, steps: w.steps }))});`,
  w.done ? `INSERT INTO user_state (key, done) VALUES (${q(w.key)}, 1);` : '',
  w.change ? `INSERT INTO changes (key, kind, before, detected_at) VALUES (${q(w.key)}, 'changed', ${q(JSON.stringify(w.change.before))}, ${w.change.at});` : '',
]);
console.log([...lines, `UPDATE sync_state SET last_success = ${plan.sync.lastSuccess};`].filter(Boolean).join('\n'));

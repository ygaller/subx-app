import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { migrate } from '../src/worker/database.ts';
import { MIGRATIONS } from '../src/worker/schema.ts';

/** A database made by the first `version` migrations. */
function released(version: number) {
  const db = new DatabaseSync(':memory:');
  const exec = (query: string, ...values: (string | number | null)[]) => {
    if (!values.length && !/^\s*SELECT/i.test(query)) { db.exec(query); return { toArray: () => [] }; }
    const rows = db.prepare(query).all(...values);
    return { toArray: () => rows, one: () => rows[0] };
  };
  const storage = { sql: { exec }, transactionSync: (f: () => unknown) => f() } as unknown as DurableObjectStorage;
  db.exec(`${MIGRATIONS.slice(0, version).join(';')}; CREATE TABLE schema_version (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL); INSERT INTO schema_version VALUES (1, ${version});`);
  return { db, storage };
}

it('adds races to a runner who already has data', () => {
  const { db, storage } = released(1);
  db.exec("INSERT INTO user_state (key, done) VALUES ('kept', 1)");
  migrate(storage);
  migrate(storage);
  expect(db.prepare('SELECT key, done FROM user_state').all()).toMatchObject([{ key: 'kept', done: 1 }]);
  db.exec("INSERT INTO races (id, name, date, is_primary) VALUES ('a', 'A', '2027-01-01', 1), ('b', 'B', '2027-01-02', 0), ('c', 'C', '2027-01-03', 0)");
  expect(db.prepare('SELECT id FROM races WHERE is_primary = 1').all()).toMatchObject([{ id: 'a' }]);
});

it('allows more than one primary race for a runner who already has one', () => {
  const { db, storage } = released(4);
  db.exec("INSERT INTO races (id, name, date, is_primary) VALUES ('a', 'A', '2026-01-01', 1), ('b', 'B', '2027-01-02', 0)");
  migrate(storage);
  migrate(storage);
  db.exec("UPDATE races SET is_primary = 1 WHERE id = 'b'");
  expect(db.prepare('SELECT id, is_primary FROM races ORDER BY id').all()).toMatchObject([{ id: 'a', is_primary: 1 }, { id: 'b', is_primary: 1 }]);
});

it('adds the threshold pace to a runner who already has settings and races', () => {
  const { db, storage } = released(2);
  db.exec("UPDATE settings SET week_start = 1; INSERT INTO races (id, name, date) VALUES ('a', 'A', '2027-01-01')");
  migrate(storage);
  migrate(storage);
  expect(db.prepare('SELECT week_start, threshold_pace FROM settings').all()).toMatchObject([{ week_start: 1, threshold_pace: null }]);
  expect(db.prepare('SELECT id FROM races').all()).toMatchObject([{ id: 'a' }]);
});

it('leaves load on for a runner who already set a threshold pace', () => {
  const { db, storage } = released(3);
  db.exec('UPDATE settings SET threshold_pace = 270');
  migrate(storage);
  migrate(storage);
  expect(db.prepare('SELECT threshold_pace, load_off FROM settings').all()).toMatchObject([{ threshold_pace: 270, load_off: 0 }]);
});

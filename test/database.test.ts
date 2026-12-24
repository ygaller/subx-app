import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { migrate } from '../src/worker/database.ts';
import { MIGRATIONS } from '../src/worker/schema.ts';

it('adds races to a runner who already has data', () => {
  const db = new DatabaseSync(':memory:');
  const exec = (query: string, ...values: (string | number | null)[]) => {
    if (!values.length && !/^\s*SELECT/i.test(query)) { db.exec(query); return { toArray: () => [] }; }
    const rows = db.prepare(query).all(...values);
    return { toArray: () => rows, one: () => rows[0] };
  };
  const storage = { sql: { exec }, transactionSync: (f: () => unknown) => f() } as unknown as DurableObjectStorage;
  db.exec(`${MIGRATIONS[0]}; CREATE TABLE schema_version (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL); INSERT INTO schema_version VALUES (1, 1);
    INSERT INTO user_state (key, done) VALUES ('kept', 1);`);
  migrate(storage);
  migrate(storage);
  expect(db.prepare('SELECT key, done FROM user_state').all()).toMatchObject([{ key: 'kept', done: 1 }]);
  db.exec("INSERT INTO races (id, name, date, is_primary) VALUES ('a', 'A', '2027-01-01', 1), ('b', 'B', '2027-01-02', 0), ('c', 'C', '2027-01-03', 0)");
  expect(() => db.exec("UPDATE races SET is_primary = 1 WHERE id = 'b'")).toThrow(/UNIQUE/);
});

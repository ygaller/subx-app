import { MIGRATIONS } from './schema.ts';

type Value = string | number | null;

class Statement {
  constructor(private sql: SqlStorage, readonly query: string, private values: Value[] = []) {}
  bind(...values: Value[]) { return new Statement(this.sql, this.query, values); }
  rows() { return this.sql.exec(this.query, ...this.values).toArray(); }
  result() {
    const results = this.rows();
    return { success: true, results, meta: { changes: this.sql.exec<{ n: number }>('SELECT changes() AS n').one().n } };
  }
  async first() { return this.rows()[0] ?? null; }
  async all() { return this.result(); }
  async run() { return this.result(); }
}

/** One runner's own database, with the part of D1's interface that this app uses. */
export function openDatabase(storage: DurableObjectStorage): D1Database {
  const adapter = {
    prepare: (query: string) => new Statement(storage.sql, query),
    // Everything or nothing, like D1.
    batch: async (statements: Statement[]) => storage.transactionSync(() => statements.map((s) => s.result())),
  };
  return adapter as unknown as D1Database;
}

export const hasDatabase = ({ sql }: DurableObjectStorage) =>
  sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_version'").toArray().length > 0;

export function migrate(storage: DurableObjectStorage) {
  storage.transactionSync(() => {
    const { sql } = storage;
    sql.exec('CREATE TABLE IF NOT EXISTS schema_version (id INTEGER PRIMARY KEY CHECK (id = 1), version INTEGER NOT NULL)');
    sql.exec('INSERT OR IGNORE INTO schema_version VALUES (1, 0)');
    const { version } = sql.exec<{ version: number }>('SELECT version FROM schema_version').one();
    if (version >= MIGRATIONS.length) return;
    for (const change of MIGRATIONS.slice(version)) sql.exec(change);
    sql.exec('UPDATE schema_version SET version = ?', MIGRATIONS.length);
  });
}

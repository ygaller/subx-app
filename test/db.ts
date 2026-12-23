import { readdirSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll } from 'vitest';
import { getPlatformProxy } from 'wrangler';

/** A real local D1 database. Call `reset` before each test. */
export function useDatabase() {
  let proxy: Awaited<ReturnType<typeof getPlatformProxy<{ DB: D1Database }>>>;
  beforeAll(async () => {
    proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: 'test/wrangler.test.jsonc', persist: false });
  });
  afterAll(() => proxy.dispose());
  return {
    async reset(): Promise<D1Database> {
      const DB = proxy.env.DB;
      const { results } = await DB.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf%' ESCAPE '\\' AND name NOT LIKE 'sqlite%'",
      ).all<{ name: string }>();
      const sql = readdirSync('migrations').sort().map((f) => readFileSync(`migrations/${f}`, 'utf8')).join('\n');
      await DB.batch([
        ...results.map((t) => DB.prepare(`DROP TABLE "${t.name}"`)),
        ...sql.split(/;\s*(?:\n|$)/).filter((s) => s.trim()).map((s) => DB.prepare(s)),
      ]);
      return DB;
    },
  };
}

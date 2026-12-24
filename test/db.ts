import { afterAll, beforeAll } from 'vitest';
import { getPlatformProxy } from 'wrangler';
import type { AppEnv } from '../src/worker/routes.ts';
import { MIGRATIONS } from '../src/worker/schema.ts';

/** What the routes get from a runner's object, on a test database. */
export const testEnv = (DB: D1Database, over: Partial<AppEnv> = {}): AppEnv => ({
  DB, token: 'token', exists: () => true, create: () => {}, erase: async () => {}, paused: async () => false, pause: async () => {}, pushKey: async () => 'key', raceList: async () => ({ races: [], updated: { runpanel: null, rundida: null } }), wake: async () => true, reschedule: async () => {}, listCalendar: async () => {}, ...over,
});

/** A real local database with the same SQL as a runner's. Call `reset` before each test. */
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
      const sql = MIGRATIONS.join('\n');
      await DB.batch([
        ...results.map((t) => DB.prepare(`DROP TABLE "${t.name}"`)),
        ...sql.split(/;\s*(?:\n|$)/).filter((s) => s.trim()).map((s) => DB.prepare(s)),
      ]);
      return DB;
    },
  };
}

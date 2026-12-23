import { checkAccess } from './subx/access.ts';

interface Env {
  DB: D1Database;
}

export default {
  async scheduled(_event, env) {
    const { result, status } = await checkAccess();
    await env.DB.prepare('INSERT INTO access_checks (checked_at, result, status) VALUES (?, ?, ?)')
      .bind(new Date().toISOString(), result, status)
      .run();
  },
} satisfies ExportedHandler<Env>;

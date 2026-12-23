import { checkAccess } from './subx/access.ts';
import { syncPlan, type SyncEnv } from './sync.ts';

export default {
  async scheduled(_event, env) {
    if ((await syncPlan(env)) !== 'not-set-up') return;
    // Until setup is complete, keep confirming that sub-x is reachable.
    const { result, status } = await checkAccess();
    await env.DB.prepare('INSERT INTO access_checks (checked_at, result, status) VALUES (?, ?, ?)')
      .bind(new Date().toISOString(), result, status)
      .run();
  },
} satisfies ExportedHandler<SyncEnv>;

import { sendAlerts } from './alerts.ts';
import { app, type AppEnv } from './routes.ts';
import { checkAccess } from './subx/access.ts';
import { syncPlan } from './sync.ts';

export default {
  fetch: app.fetch,
  async scheduled(_event, env) {
    let synced;
    try {
      synced = await syncPlan(env);
    } finally {
      // Changes found overnight or while the app was open may still be waiting.
      await sendAlerts(env);
    }
    if (synced !== 'not-set-up') return;
    // Until setup is complete, keep confirming that sub-x is reachable.
    const { result, status } = await checkAccess();
    await env.DB.prepare('INSERT INTO access_checks (checked_at, result, status) VALUES (?, ?, ?)')
      .bind(new Date().toISOString(), result, status)
      .run();
  },
} satisfies ExportedHandler<AppEnv>;

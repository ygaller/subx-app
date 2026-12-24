import { addDays } from '../shared/dates.ts';
import { type ErrorKind, hasGarmin, postGarminSync, SubxError } from './subx/client.ts';
import { findRecord } from './subx/normalize.ts';
import { contentJson, fetchRaw, type SyncEnv } from './sync.ts';

export type GarminResult = 'sent' | 'unknown' | 'failed' | 'busy' | 'missing' | 'plan-changed' | 'not-connected' | ErrorKind;

const MAX_RUN = 5 * 60_000;

/** Asks sub-x to send one workout to the watch. Never repeats a request, because that could create a duplicate. */
export async function sendToGarmin(
  env: SyncEnv, key: string,
  { now = Date.now(), fetcher = ((input, init) => fetch(input, init)) as typeof fetch } = {},
): Promise<GarminResult> {
  const { DB, token } = env;
  const stored = await DB.prepare('SELECT subx_id, date, content FROM workouts WHERE key = ? AND removed = 0').bind(key).first<{ subx_id: string; date: string; content: string }>();
  if (!stored) return 'missing';

  const claim = await DB.prepare(
    `INSERT INTO garmin_sends (key, sending_since) VALUES (?1, ?2)
     ON CONFLICT (key) DO UPDATE SET sending_since = ?2 WHERE sending_since <= ?3`,
  ).bind(key, now, now - MAX_RUN).run();
  if (claim.meta.changes === 0) return 'busy';

  try {
    if (!(await hasGarmin(fetcher, token))) return 'not-connected';
    const found = findRecord(await fetchRaw(fetcher, token, stored.date, addDays(stored.date, 1)), stored.subx_id);
    // Send only what the user is looking at.
    if (!found || found.workout.date !== stored.date || contentJson(found.workout) !== stored.content) return 'plan-changed';

    const result = await postGarminSync(fetcher, token, found.record);
    if (result !== 'failed') {
      await DB.prepare('UPDATE garmin_sends SET result = ?, sent_at = ?, content = ? WHERE key = ?')
        .bind(result, now, sentJson(stored.date, stored.content), key).run();
    }
    return result;
  } catch (e) {
    if (!(e instanceof SubxError)) throw e;
    return e.kind;
  } finally {
    await DB.prepare('UPDATE garmin_sends SET sending_since = 0 WHERE key = ?').bind(key).run();
  }
}

export const sentJson = (date: string, content: string) => `${date} ${content}`;

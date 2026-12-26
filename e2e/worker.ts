import publicKey from '../.wrangler/e2e/public.json';
import { addDays, utcDate, weekStart } from '../src/shared/dates.ts';
import server, { Directory as RealDirectory, type Env, Runner as RealRunner } from '../src/worker/index.ts';

const step = (meters: number, pace: number) => ({
  type: 'WorkoutStep', intensity: 'INTERVAL', durationType: 'DISTANCE', durationValue: String(meters), durationValueType: 'METER', targetType: 'PACE', targetValue: '0', runnerPace: pace,
});
/** Every runner has the same invented week, except for a note that names them. Refreshing twice shows a changed workout. */
const asked = new Map<string, number>();
function planOf(runner: string) {
  const n = asked.get(runner) ?? 0;
  asked.set(runner, n + 1);
  const sunday = weekStart(utcDate(Date.now()), 0);
  const w = (id: string, day: number, workoutName: string, meters: number) =>
    ({ _id: `${runner}-${id}`, dateObject: `${addDays(sunday, day)}T00:00:00.000Z`, runnerPhone: 'PHONE-IN-ANSWER', workout: { workoutName, workoutNotes: `only for ${runner}`, steps: [step(meters, 300)] } });
  // The first check also asks for earlier months.
  return { success: true, value: [w('zones', 2, 'Zones', 8000), w('threshold', 3, 'Threshold', n < 2 ? 4000 : 5000), w('long', 5, 'שבת ארוכה', 16000)] };
}

/** A run and a walk that name their runner, with details that the app must not pass on or keep. */
const activitiesOf = (runner: string) => ({ success: true, value: ['RUNNING', 'WALKING'].map((activityType) => ({
  _id: `${runner}-${activityType}`, runnerId: runner, runnerPhone: 'PHONE-IN-ANSWER', startingLatitudeInDegree: 12.345678, activityName: `${activityType} of ${runner}`, activityType,
  startTimeInSeconds: Math.floor(Date.now() / 1000) - 86_400, startTimeOffsetInSeconds: 7200, distanceInMeters: 7654, durationInSeconds: 2345, averageHeartRateInBeatsPerMinute: 143,
})) });

const garminSends: string[] = [];
const wakes: unknown[] = [];
const raceRequests: string[] = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (url.includes('/service_accounts/')) return Response.json({ keys: [publicKey] });
  if (url === 'https://www.sub.cx/') return new Response('/static/js/main.abc.js');
  if (url.endsWith('/main.abc.js')) return new Response(`"${'AI' + 'za' + 'x'.repeat(35)}"`);
  if (url.startsWith('https://fcm.googleapis.com/')) {
    wakes.push({ to: url, method: init!.method, body: init!.body ?? null, headers: Object.fromEntries(new Headers(init!.headers)) });
    return new Response(null, { status: url.endsWith('/gone') ? 410 : 201 });
  }
  if (url.startsWith('https://runpanel.co.il/') || url.startsWith('https://rundida.com/')) {
    raceRequests.push(JSON.stringify([url, init?.method ?? 'GET', Object.fromEntries(new Headers(init?.headers)), init?.body ?? null]));
    const line = (i: number) => `<h2>Month</h2><p><strong>${String(i + 1).padStart(2, '0')}/06/88 – </strong><a href="https://race.example.com/${i}">מרוץ בדיקה ${'א'.repeat(i + 1)}</a> &#8211; 5, 10 ק&quot;מ.</p>`;
    return Response.json(url.includes('runpanel')
      ? [{ content: { rendered: Array.from({ length: 12 }, (_, i) => line(i)).join('') } }]
      : { active: Array.from({ length: 45 }, (_, i) => ({ name: { en: `2088 Invented ${i} Marathon - Jun 19` }, date: '2088-06-19T07:00:00-05:00', city: 'Town', country: 'US', url: 'https://rundida.com/marathon/x/' })) });
  }
  const token = new Headers(init?.headers).get('authorization')!.slice(7);
  const { sub } = JSON.parse(atob(token.split('.')[1]!.replaceAll('-', '+').replaceAll('_', '/'))) as { sub: string };
  if (url.includes('/workout/getWorkouts')) return Response.json(planOf(sub));
  if (url.includes('/activity/getSummaries')) return Response.json(activitiesOf(sub));
  if (url.endsWith('/hasGarminOAuth')) return Response.json(true);
  if (url.endsWith('/workout/garminSync')) {
    garminSends.push(`${sub} sent ${(JSON.parse(String(init!.body)) as { _id: string })._id}`);
    return Response.json({ success: true });
  }
  throw new Error(`Unexpected request: ${url}`);
}) as typeof fetch;

export class Runner extends RealRunner {
  /** Everything this object holds. */
  dump(): string {
    const { sql } = this.ctx.storage;
    const tables = sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf%' ESCAPE '\\' AND name NOT LIKE 'sqlite%'").toArray();
    return JSON.stringify(tables.map(({ name }) => [name, sql.exec(`SELECT * FROM "${name}"`).toArray()]));
  }
  due() { return this.ctx.storage.getAlarm(); }
  expire() {
    this.ctx.storage.sql.exec('UPDATE settings SET last_used = last_used - ?', 184 * 86_400_000);
    return this.alarm();
  }
  /** An alarm that nothing is due for. */
  ring() { return this.alarm(); }
  /** As if the planned time of the next wake-up had come. */
  wakeUp() {
    this.ctx.storage.sql.exec('UPDATE settings SET next_wake = 1 WHERE next_wake IS NOT NULL');
    return this.alarm();
  }
  /** As if the last check was long ago. */
  rewind() { this.ctx.storage.sql.exec('UPDATE sync_state SET last_attempt = 0'); }
}
export class Directory extends RealDirectory {
  async dump(): Promise<string> { return JSON.stringify([...(await this.ctx.storage.list())]); }
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    if (!pathname.startsWith('/test/')) return server.fetch(request as never, env as never, ctx as never);
    const directory = env.DIRECTORY.get(env.DIRECTORY.idFromName('directory'));
    if (pathname === '/test/sends') return Response.json(garminSends);
    if (pathname === '/test/wakes') return Response.json(wakes);
    if (pathname === '/test/race-requests') return Response.json(raceRequests);
    if (pathname === '/test/directory') return new Response(await directory.dump());
    // Found the way the server finds it, from the calendar link.
    const link = searchParams.get('calendar')!;
    const id = await directory.findCalendar([...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(link)))].map((x) => x.toString(16).padStart(2, '0')).join(''));
    if (!id) return new Response('none');
    const runner = env.RUNNER.get(env.RUNNER.idFromString(id));
    if (pathname === '/test/expire') await runner.expire();
    if (pathname === '/test/wake') await runner.wakeUp();
    if (pathname === '/test/alarm') await runner.ring();
    if (pathname === '/test/rewind') await runner.rewind();
    return Response.json({ dump: await runner.dump(), due: await runner.due() });
  },
} satisfies ExportedHandler<Omit<Env, 'RUNNER' | 'DIRECTORY'> & { RUNNER: DurableObjectNamespace<Runner>; DIRECTORY: DurableObjectNamespace<Directory> }>;

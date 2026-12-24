import { DurableObject } from 'cloudflare:workers';
import { hasDatabase, migrate, openDatabase } from './database.ts';
import { hash } from './directory.ts';
import type { Env } from './index.ts';
import { type OldData, receiveOld } from './old.ts';
import { app } from './routes.ts';
import { wake } from './push.ts';
import { type Checks, nextWake } from '../shared/schedule.ts';
import { lookUpZone, type ZoneClock } from '../shared/zone.ts';

const DAY = 86_400_000;
const KEEP = 183 * DAY;
/** Seconds. A phone that was off for longer waits for the next check. */
const WAKE_TTL = 3 * 3600;

interface Clock { time_zone: string | null; checks: Checks; zone_clock: string | null; next_wake: number | null; last_used: number; devices: number }

/** One runner's data and everything that works on it. No code here can reach another runner's. */
export class Runner extends DurableObject<Env> {
  private DB = openDatabase(this.ctx.storage);
  private ready = hasDatabase(this.ctx.storage);

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    if (this.ready) migrate(ctx.storage);
  }

  private get directory() { return this.env.DIRECTORY.get(this.env.DIRECTORY.idFromName('directory')); }

  /** Only `index.ts` calls this, after checking who is asking. */
  override async fetch(request: Request): Promise<Response> {
    const token = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
    const response = await app.fetch(request, {
      DB: this.DB,
      token,
      exists: () => this.ready,
      create: () => this.create(),
      erase: () => this.erase(),
      paused: async () => this.directory.paused(),
      pause: async () => this.directory.pause(),
      pushKey: async () => this.directory.pushKey(),
      wake: (endpoint) => this.wakeDevice(endpoint),
      reschedule: () => this.schedule(),
      listCalendar: async (current, previous) => {
        await this.directory.addCalendar(await hash(current), this.ctx.id.toString());
        if (previous && previous !== current) await this.directory.removeCalendar(await hash(previous));
      },
    }, this.ctx as unknown as ExecutionContext);
    if (this.ready && token) await this.used();
    return response;
  }

  /** Temporary, see old.ts. */
  async receive(data: OldData) {
    await receiveOld(this.DB, data);
    // The link already added to a calendar app keeps working.
    const row = await this.DB.prepare('SELECT calendar_token FROM settings').first<{ calendar_token: string | null }>();
    if (row?.calendar_token) await this.directory.addCalendar(await hash(row.calendar_token), this.ctx.id.toString());
    await this.schedule();
  }

  private create() {
    migrate(this.ctx.storage);
    // From the first moment, or new data would look as if it had never been used and be deleted.
    this.ctx.storage.sql.exec('UPDATE settings SET last_used = ? WHERE last_used = 0', Date.now());
    this.ready = true;
  }

  private async clock() {
    return (await this.DB.prepare('SELECT time_zone, checks, zone_clock, next_wake, last_used, (SELECT COUNT(*) FROM push_devices) AS devices FROM settings').first<Clock>())!;
  }

  private async used() {
    const now = Date.now();
    const known = await this.ctx.storage.getAlarm();
    if (known && now - (await this.clock()).last_used < DAY) return;
    await this.DB.prepare('UPDATE settings SET last_used = ?').bind(now).run();
    await this.schedule();
  }

  /** An object has one alarm. It serves both the next wake-up and the end of unused data. */
  private async schedule() {
    const c = await this.clock();
    let next: number | null = null;
    if (c.devices && c.time_zone) {
      const zone = c.time_zone;
      let known = c.zone_clock ? (JSON.parse(c.zone_clock) as ZoneClock) : null;
      const offsetAt = (time: number) => {
        if (known?.zone !== zone || time < known.from || time >= known.until) known = lookUpZone(zone, time);
        return known.offset;
      };
      const now = Date.now();
      offsetAt(now);
      const current = known;
      next = nextWake(now, c.checks, this.delay(), offsetAt);
      await this.DB.prepare('UPDATE settings SET zone_clock = ?').bind(JSON.stringify(current)).run();
    }
    await this.DB.prepare('UPDATE settings SET next_wake = ?').bind(next).run();
    await this.ctx.storage.setAlarm(Math.min(next ?? Infinity, c.last_used + KEEP));
  }

  /** Up to five minutes, always the same for one runner, so they don't all reach sub-x at once. */
  private delay() { return (parseInt(this.ctx.id.toString().slice(0, 8), 16) % 300) * 1000; }

  private async wakeDevice(endpoint: string): Promise<boolean> {
    const result = await wake(endpoint, await this.directory.pushHeader(new URL(endpoint).origin), WAKE_TTL);
    if (result === 'gone') await this.DB.prepare('DELETE FROM push_devices WHERE endpoint = ?').bind(endpoint).run();
    return result === 'sent';
  }

  override async alarm() {
    if (!this.ready) return;
    const now = Date.now();
    const { last_used, next_wake } = await this.clock();
    if (now >= last_used + KEEP) return this.erase();
    const { results } = await this.DB.prepare('SELECT endpoint FROM push_devices').all<{ endpoint: string }>();
    // The next one is planned first, so a repeated alarm can't wake anyone twice.
    await this.schedule();
    if (next_wake && next_wake <= now) await Promise.all(results.map((d) => this.wakeDevice(d.endpoint).catch(() => false)));
  }

  private async erase() {
    if (!this.ready) return;
    const row = await this.DB.prepare('SELECT calendar_token FROM settings').first<{ calendar_token: string | null }>();
    if (row?.calendar_token) await this.directory.removeCalendar(await hash(row.calendar_token));
    this.ready = false;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}

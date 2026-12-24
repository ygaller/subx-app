import { DurableObject } from 'cloudflare:workers';
import { hasDatabase, migrate, openDatabase } from './database.ts';
import { hash } from './directory.ts';
import type { Env } from './index.ts';
import { app } from './routes.ts';

const DAY = 86_400_000;
const KEEP = 183 * DAY;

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
      create: () => { migrate(this.ctx.storage); this.ready = true; },
      erase: () => this.erase(),
      paused: async () => this.directory.paused(),
      pause: async () => this.directory.pause(),
      listCalendar: async (current, previous) => {
        await this.directory.addCalendar(await hash(current), this.ctx.id.toString());
        if (previous && previous !== current) await this.directory.removeCalendar(await hash(previous));
      },
    }, this.ctx as unknown as ExecutionContext);
    if (this.ready && token) await this.keep();
    return response;
  }

  private async keep() {
    const due = Date.now() + KEEP;
    if (((await this.ctx.storage.getAlarm()) ?? 0) < due - DAY) await this.ctx.storage.setAlarm(due);
  }

  /** Runs when the runner hasn't used the app for six months. */
  override async alarm() { await this.erase(); }

  private async erase() {
    if (!this.ready) return;
    const row = await this.DB.prepare('SELECT calendar_token FROM settings').first<{ calendar_token: string | null }>();
    if (row?.calendar_token) await this.directory.removeCalendar(await hash(row.calendar_token));
    this.ready = false;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}

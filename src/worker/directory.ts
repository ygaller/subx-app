import { DurableObject } from 'cloudflare:workers';
import { findApiKey, SubxError } from './subx/client.ts';

const DAY = 86_400_000;
export const BOT_CHECK_WAIT = 3_600_000;

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const hash = async (text: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

/** The few things all runners share. It holds no plan, name, email or token. */
export class Directory extends DurableObject {
  /** Turns sub-x account numbers into the scrambled ids this app uses. Losing it would orphan every runner's data. */
  async scrambler(): Promise<Uint8Array> {
    const saved = await this.ctx.storage.get<Uint8Array>('scrambler');
    if (saved) return saved;
    const made = crypto.getRandomValues(new Uint8Array(32));
    await this.ctx.storage.put('scrambler', made);
    return made;
  }

  /** sub-x's public sign-in key, looked up on its site once a day. */
  async signInKey(): Promise<string | null> {
    const saved = await this.ctx.storage.get<{ key: string; at: number }>('sign-in-key');
    if (saved && Date.now() - saved.at < DAY) return saved.key;
    if (!(await this.paused())) {
      try {
        const key = await findApiKey((i, o) => fetch(i, o));
        await this.ctx.storage.put('sign-in-key', { key, at: Date.now() });
        return key;
      } catch (e) {
        if (!(e instanceof SubxError)) throw e;
        if (e.kind === 'bot-check') await this.pause();
      }
    }
    return saved?.key ?? null;
  }

  /** A bot check for one runner is a sign to leave sub-x alone for all of them. */
  async pause() { await this.ctx.storage.put('paused-until', Date.now() + BOT_CHECK_WAIT); }
  async paused() { return ((await this.ctx.storage.get<number>('paused-until')) ?? 0) > Date.now(); }

  async addCalendar(tokenHash: string, runner: string) { await this.ctx.storage.put(`calendar:${tokenHash}`, runner); }
  async removeCalendar(tokenHash: string) { await this.ctx.storage.delete(`calendar:${tokenHash}`); }
  async findCalendar(tokenHash: string) { return (await this.ctx.storage.get<string>(`calendar:${tokenHash}`)) ?? null; }
}

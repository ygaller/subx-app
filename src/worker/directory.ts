import { DurableObject } from 'cloudflare:workers';
import type { RaceList } from '../shared/api.ts';
import { raceList } from './races/list.ts';
import { findApiKey, SubxError } from './subx/client.ts';

const DAY = 86_400_000;
export const BOT_CHECK_WAIT = 3_600_000;

const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' };
const base64 = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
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

  private loading: Promise<RaceList> | null = null;
  /** Races to add from. Runners who ask at the same moment share one download. */
  async raceList(): Promise<RaceList> {
    this.loading ??= raceList(this.ctx.storage, (i, o) => fetch(i, o), Date.now()).finally(() => { this.loading = null; });
    return this.loading;
  }

  private async pushKeys(): Promise<{ publicKey: string; privateKey: JsonWebKey }> {
    return this.ctx.blockConcurrencyWhile(async () => {
      const saved = await this.ctx.storage.get<{ publicKey: string; privateKey: JsonWebKey }>('push-keys');
      if (saved) return saved;
      const pair = (await crypto.subtle.generateKey(ECDSA, true, ['sign', 'verify'])) as CryptoKeyPair;
      const made = {
        publicKey: base64((await crypto.subtle.exportKey('raw', pair.publicKey)) as ArrayBuffer),
        privateKey: (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey,
      };
      await this.ctx.storage.put('push-keys', made);
      return made;
    });
  }
  async pushKey() { return (await this.pushKeys()).publicKey; }

  /** Proves to a browser's push service that a wake-up comes from this app. Names the software, not a person. */
  async pushHeader(audience: string): Promise<string> {
    const { publicKey, privateKey } = await this.pushKeys();
    const key = await crypto.subtle.importKey('jwk', privateKey, ECDSA, false, ['sign']);
    const claims = { aud: audience, exp: Math.floor(Date.now() / 1000) + 3600, sub: 'https://github.com/ygaller/subx-app' };
    const text = [{ typ: 'JWT', alg: 'ES256' }, claims].map((x) => base64(new TextEncoder().encode(JSON.stringify(x)))).join('.');
    const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(text));
    return `vapid t=${text}.${base64(signature)}, k=${publicKey}`;
  }

  async addCalendar(tokenHash: string, runner: string) { await this.ctx.storage.put(`calendar:${tokenHash}`, runner); }
  async removeCalendar(tokenHash: string) { await this.ctx.storage.delete(`calendar:${tokenHash}`); }
  async findCalendar(tokenHash: string) { return (await this.ctx.storage.get<string>(`calendar:${tokenHash}`)) ?? null; }
}

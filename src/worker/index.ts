import { Directory, hash } from './directory.ts';
import { moveOnce, wasUnlocked } from './old.ts';
import { Runner } from './runner.ts';
import { verifyToken } from './verify.ts';

export { Directory, Runner };

export interface Env {
  RUNNER: DurableObjectNamespace<Runner>;
  DIRECTORY: DurableObjectNamespace<Directory>;
  /** Temporary, see old.ts. */
  OLD_DB?: D1Database;
  APP_KEY?: string;
}

const MAX_BODY = 16_384;
const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

let scrambler: CryptoKey | null = null;
async function runnerFor(env: Env, account: string) {
  scrambler ??= await crypto.subtle.importKey('raw', await directory(env).scrambler(), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const id = await crypto.subtle.sign('HMAC', scrambler, new TextEncoder().encode(account));
  return env.RUNNER.get(env.RUNNER.idFromName(btoa(String.fromCharCode(...new Uint8Array(id)))));
}
const directory = (env: Env) => env.DIRECTORY.get(env.DIRECTORY.idFromName('directory'));

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);
    try {
      if (pathname.startsWith('/calendar/')) {
        // Google Calendar can't sign in, so the address itself is the secret.
        const token = /^\/calendar\/([\w-]{43})\.ics$/.exec(pathname)?.[1];
        const runner = token && request.method === 'GET' && (await directory(env).findCalendar(await hash(token)));
        if (!runner) return new Response('Not found', { status: 404 });
        return await env.RUNNER.get(env.RUNNER.idFromString(runner)).fetch(new Request(request.url));
      }
      if (pathname === '/api/config' && request.method === 'GET') {
        const key = await directory(env).signInKey();
        return key ? reply({ key }) : reply({ error: 'unavailable' }, 502);
      }
      if (!pathname.startsWith('/api/')) return reply({ error: 'not-found' }, 404);
      // Whose data this is comes from the signed token and from nothing else in the request.
      const token = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
      const account = token && (await verifyToken(token));
      if (!account) return reply({ error: 'signed-out' }, 401);
      if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return reply({ error: 'too-large' }, 413);
      const runner = await runnerFor(env, account);
      const response = await runner.fetch(request);
      const { OLD_DB, APP_KEY } = env;
      if (pathname === '/api/start' && response.ok && OLD_DB && APP_KEY && (await wasUnlocked(OLD_DB, APP_KEY, request.headers.get('cookie') ?? ''))) {
        await moveOnce(OLD_DB, async (data) => runner.receive(data));
      }
      return response;
    } catch {
      return reply({ error: 'server' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;

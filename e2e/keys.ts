import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Invented signing keys, made for each run.
const DIR = '.wrangler/e2e';
const algorithm = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };

if (import.meta.url === pathToFileURL(process.argv[1]!).href) {
  mkdirSync(DIR, { recursive: true });
  const { publicKey, privateKey } = (await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify'])) as CryptoKeyPair;
  writeFileSync(`${DIR}/public.json`, JSON.stringify({ ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: 'e2e' }));
  writeFileSync(`${DIR}/private.json`, JSON.stringify(await crypto.subtle.exportKey('jwk', privateKey)));
}

const b64 = (v: string | ArrayBuffer) => Buffer.from(typeof v === 'string' ? v : new Uint8Array(v)).toString('base64url');

/** A token like Google's for one invented runner. */
export async function mint(sub: string, claims: object = {}, foreign = false): Promise<string> {
  const key = foreign
    ? ((await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify'])) as CryptoKeyPair).privateKey
    : await crypto.subtle.importKey('jwk', JSON.parse(readFileSync(`${DIR}/private.json`, 'utf8')) as JsonWebKey, algorithm, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const body = [{ alg: 'RS256', kid: 'e2e' }, { iss: 'https://securetoken.google.com/sub-x-1', aud: 'sub-x-1', sub, email: `${sub}@example.com`, iat: now, exp: now + 3600, ...claims }]
    .map((x) => b64(JSON.stringify(x))).join('.');
  return `${body}.${b64(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(body)))}`;
}

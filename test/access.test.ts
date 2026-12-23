import { describe, expect, it, vi } from 'vitest';
import { checkAccess, classifyAccess } from '../src/worker/subx/access.ts';

const res = (status: number, headers: Record<string, string> = {}) =>
  new Response(null, { status, headers });

describe('classifyAccess', () => {
  it.each([
    [200, {}, 'ok'],
    [401, {}, 'signed-out'],
    [429, { 'cf-mitigated': 'challenge' }, 'bot-check'],
    [403, { 'cf-mitigated': 'challenge' }, 'bot-check'],
    [200, { 'cf-mitigated': 'challenge' }, 'bot-check'],
    [429, {}, 'unavailable'],
    [403, {}, 'unavailable'],
    [503, {}, 'unavailable'],
  ] as const)('%i with %o is %s', (status, headers, expected) => {
    expect(classifyAccess(res(status, headers))).toBe(expected);
  });
});

describe('checkAccess', () => {
  it('makes one request, without credentials', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => res(401));
    expect(await checkAccess(fetcher)).toEqual({ result: 'signed-out', status: 401 });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const headers = new Headers(fetcher.mock.calls[0]![1]?.headers);
    expect(headers.has('authorization')).toBe(false);
    expect(headers.has('cookie')).toBe(false);
  });

  it('reports a network failure as unavailable', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => { throw new TypeError('network'); });
    expect(await checkAccess(fetcher)).toEqual({ result: 'unavailable', status: 0 });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});

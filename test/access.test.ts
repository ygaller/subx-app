import { describe, expect, it } from 'vitest';
import { classifyAccess } from '../src/worker/subx/access.ts';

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


import { describe, expect, it } from 'vitest';
import { composeAlert, type News } from '../src/shared/alert.ts';
import type { Snapshot } from '../src/shared/api.ts';

const snap = (date: string, name = 'Threshold', meters = 5000, notes = ''): Snapshot =>
  ({ date, name, notes, steps: [{ kind: 'step', intensity: 'INTERVAL', duration: { type: 'distance', meters }, target: { type: 'easy' }, note: '' }] });
const news = (over: Partial<News>): News => ({ key: 'k', before: null, now: null, movedTo: null, ...over });
const plain = (s: string) => s.replace(/[\u2068\u2069]/g, '');

describe('alert text', () => {
  it('shows before and after for one changed workout', () => {
    const a = composeAlert([news({ before: snap('2026-12-23'), now: snap('2026-12-23', 'Threshold', 8000) })])!;
    expect([a.title, plain(a.body), a.url]).toEqual(['Your coach changed Wednesday 23', 'Threshold\nWorkout: 5 km easy → 8 km easy', '/#workout%2Fk']);
  });
  it('describes one new and one removed workout', () => {
    const added = composeAlert([news({ now: snap('2026-12-24', 'קל') })])!;
    expect([added.title, plain(added.body)]).toEqual(['New workout on Thursday 24', 'קל\n5 km easy']);
    expect(added.body).toContain('\u2068קל\u2069');
    const removed = composeAlert([news({ before: snap('2026-12-25', 'Hills') })])!;
    expect([removed.title, plain(removed.body), removed.url]).toEqual(['Workout removed from Friday 25', 'Hills', '/#week%2F2026-12-25']);
  });
  it('groups several, in date order, and opens the first week', () => {
    const a = composeAlert([
      news({ key: 'b', before: snap('2026-12-25', 'Hills') }),
      news({ key: 'a', before: snap('2026-12-23'), now: snap('2026-12-23', 'Threshold', 8000) }),
    ])!;
    expect([a.title, plain(a.body), a.url]).toEqual(['2 changes to your plan', 'Wed 23: Threshold changed\nFri 25: Hills removed', '/#week%2F2026-12-23']);
  });
  it('announces a new week and shortens a long list', () => {
    const a = composeAlert(Array.from({ length: 9 }, (_, i) => news({ key: String(i), now: snap(`2026-12-2${i}`, 'x'.repeat(500)) })))!;
    expect(a.title).toBe('9 new workouts');
    expect(a.body.split('\n')).toHaveLength(7);
    expect(a.body).toMatch(/and 3 more$/);
    expect(new TextEncoder().encode(JSON.stringify(a)).length).toBeLessThan(3000);
  });
  it('says that a moved day is kept', () => {
    const a = composeAlert([news({ before: snap('2026-12-23'), now: snap('2026-12-24'), movedTo: '2026-12-22' })])!;
    expect(plain(a.body)).toContain('Day: Wednesday → Thursday');
    expect(a.body).toContain('You moved this to Tuesday. Your day is kept.');
  });
  it('is silent when a change was undone', () => {
    expect(composeAlert([news({ before: snap('2026-12-23'), now: snap('2026-12-23') }), news({ key: 'x' })])).toBeNull();
  });
  it('stays small with a very long Hebrew note', () => {
    const a = composeAlert([news({ before: snap('2026-12-23'), now: snap('2026-12-23', 'T', 5000, 'אבג '.repeat(3000)) })])!;
    expect(new TextEncoder().encode(JSON.stringify(a)).length).toBeLessThan(3000);
  });
});


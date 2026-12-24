import { describe, expect, it, vi } from 'vitest';
import { raceList } from '../src/worker/races/list.ts';
import { parseRundida } from '../src/worker/races/rundida.ts';
import { parseRunpanel } from '../src/worker/races/runpanel.ts';

const page = (...lines: string[]) => [{ content: { rendered: `<h2>ינואר 2027</h2>\n${lines.map((l) => `<p>${l}</p>`).join('\n')}<p>&nbsp;</p>` } }];
const one = (line: string) => parseRunpanel(page(line))[0];
const link = '<a href="https://race.example.com/a?x=1&amp;y=2" target="_blank">';

describe('runpanel', () => {
  it('reads date, name, distances and link', () => {
    expect(one(`<strong>08/01/27 – </strong>${link}מרתון הדגמה</a> &#8211; 5, 10, 21.1, 42.2 ק&quot;מ.`)).toEqual({
      name: 'מרתון הדגמה', date: '2027-01-08', distances: [5, 10, 21.1, 42.2], url: 'https://race.example.com/a?x=1&y=2', city: '', country: 'IL', source: 'runpanel',
    });
  });
  it('reads races without a link or distances', () => {
    expect(one('<strong>17/09/27 – </strong>מרוץ קרית דוגמה – 5, 5.08 ק&quot;מ.')).toMatchObject({ name: 'מרוץ קרית דוגמה', distances: [5, 5.08], url: null });
    expect(one('<strong>08/10/27 – </strong>מרוץ הדוגמה, 5, 10 ק&quot;מ.')).toMatchObject({ name: 'מרוץ הדוגמה', distances: [5, 10] });
    expect(one('<strong>28/10/27 – </strong>מרוץ הילדים ה-2 בפרדס &#8211; כרכור')).toMatchObject({ name: 'מרוץ הילדים ה-2 בפרדס – כרכור', distances: [] });
  });
  it('ignores discount codes, championships, places and other units', () => {
    expect(one(`<strong><span>&gt;&gt; </span>09/04/27 – ${link}מרוץ</a></strong> – 2, 5, 10, <strong>אליפות ב-15 ק&quot;מ.</strong> קבלו קוד: run142027`)).toMatchObject({ name: 'מרוץ', date: '2027-04-09', distances: [2, 5, 10, 15] });
    expect(one(`<strong>21/01/27 – </strong>${link}אולטרה</a> &#8211; 100 ק&quot;מ/ 100 מייל/ 24 שעות (140 ק&quot;מ).`)).toMatchObject({ distances: [100] });
    expect(one(`<strong>05/02/27 –</strong> ${link}מדבר</a> (יער 7) &#8211; 5 ק&quot;מ. <a href="https://runpanel.co.il/x">להכנה</a>`)).toMatchObject({ name: 'מדבר', distances: [5] });
  });
  it('skips repeats, impossible dates, cancelled races and other text', () => {
    const line = `<strong>08/01/27 – </strong>${link}מרתון</a> – 5 ק&quot;מ.`;
    expect(parseRunpanel(page(line, line, '<strong>31/02/27 – </strong>אין יום', '<strong>01/03/27 – </strong>מרוץ בוטל', 'הנחה 10% עד 01/01/27'))).toHaveLength(1);
  });
  it('drops links that are not https', () => {
    expect(one('<strong>08/01/27 – </strong><a href="javascript:alert(1)">מרוץ</a>')).toMatchObject({ name: 'מרוץ', url: null });
  });
  it('finds nothing in another layout', () => {
    for (const x of [[], {}, null, [{ content: 5 }], [{ content: { rendered: '<table></table>' } }]]) expect(parseRunpanel(x)).toEqual([]);
  });
});

const event = (over: object = {}) => ({ name: { en: '2027 Invented Marathon - Jun 19' }, date: '2027-06-19T07:35:00-05:00', city: 'Duluth', country: 'US', url: 'https://rundida.com/marathon/x/', ...over });
describe('RunDida', () => {
  it('cleans the name and keeps the local date', () => {
    expect(parseRundida({ active: [event({ date: '2027-06-19T01:00:00+09:00' })] })).toEqual([
      { name: 'Invented Marathon', date: '2027-06-19', distances: [42.2], url: 'https://rundida.com/marathon/x/', city: 'Duluth', country: 'US', source: 'rundida' },
    ]);
  });
  it('keeps the new date of a postponed race, and hyphens in names', () => {
    expect(parseRundida({ active: [event({ name: { en: '2026 Aqua-Line Marathon - Postponed to Nov 21, 2027' }, date: '2027-11-21' })] })[0]).toMatchObject({ name: 'Aqua-Line Marathon', date: '2027-11-21' });
  });
  it('skips broken entries and other formats', () => {
    expect(parseRundida({ active: [event({ date: 'soon' }), event({ name: 'x' }), null, event()] })).toHaveLength(1);
    for (const x of [null, [], {}, { active: 5 }]) expect(parseRundida(x)).toEqual([]);
  });
});

describe('stored copies', () => {
  const DAY = 86_400_000;
  const NOW = Date.parse('2026-12-24T12:00:00Z');
  const many = Array.from({ length: 60 }, (_, i) => i);
  const runpanel = page(...many.map((i) => `<strong>08/01/27 – </strong>מרוץ ${'א'.repeat(i + 1)}`));
  const rundida = { active: many.map((i) => event({ name: { en: `2027 Race ${'x'.repeat(i + 1)}` } })) };
  const setup = () => {
    const data = new Map<string, unknown>();
    const storage = { get: async (k: string) => structuredClone(data.get(k)), put: async (k: string, v: unknown) => { data.set(k, v); } };
    const answers = { runpanel: () => Response.json(runpanel), rundida: () => Response.json(rundida) };
    const fetcher = vi.fn(async (url: string | URL | Request) => answers[String(url).includes('runpanel') ? 'runpanel' : 'rundida']());
    return { answers, fetcher, load: (now: number) => raceList(storage as never, fetcher as unknown as typeof fetch, now) };
  };
  it('asks each site once a day', async () => {
    const { load, fetcher } = setup();
    const first = await load(NOW);
    expect(first.races).toHaveLength(120);
    expect(first.updated).toEqual({ runpanel: NOW, rundida: NOW });
    expect(await load(NOW + DAY - 1)).toEqual(first);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect((await load(NOW + DAY)).updated.rundida).toBe(NOW + DAY);
    expect(fetcher).toHaveBeenCalledTimes(4);
  });
  it.each([
    ['an error', () => new Response('', { status: 503 })],
    ['a block page', () => new Response('<html>', { status: 200 })],
    ['a nearly empty list', () => Response.json(page('<strong>08/01/27 – </strong>מרוץ'))],
    ['no connection', () => { throw new Error('offline'); }],
  ])('keeps the old copy after %s, and waits an hour', async (_, broken) => {
    const { load, fetcher, answers } = setup();
    const first = await load(NOW);
    answers.runpanel = broken;
    const later = await load(NOW + DAY);
    expect(later.races).toHaveLength(first.races.length);
    expect(later.updated).toEqual({ runpanel: NOW, rundida: NOW + DAY });
    const calls = fetcher.mock.calls.length;
    await load(NOW + DAY + 3_599_999);
    expect(fetcher).toHaveBeenCalledTimes(calls);
    await load(NOW + DAY + 3_600_000);
    expect(fetcher).toHaveBeenCalledTimes(calls + 1);
  });
  it('works with one site down from the start', async () => {
    const { load, answers } = setup();
    answers.rundida = () => new Response('', { status: 403 });
    const list = await load(NOW);
    expect(list.updated).toEqual({ runpanel: NOW, rundida: null });
    expect(list.races).toHaveLength(60);
  });
});

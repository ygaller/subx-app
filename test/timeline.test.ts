import { describe, expect, it } from 'vitest';
import { chooseLabels, clampView, dateMarks, dayOf, distanceAxis, distances, histogram, limitsOf, nearest, pan, periodFor, periodText, scoreAxis, startView, trend, zoom } from '../src/shared/timeline.ts';

const d = (date: string) => dayOf(date);
const limits = { from: d('2024-01-01'), to: d('2027-01-01') };
const span = (v: { from: number; to: number }) => v.to - v.from;

describe('limits', () => {
  it('reach from the first run or race to today or the last race', () => {
    const l = limitsOf(['2025-03-01', '2026-01-01'], ['2024-05-05', '2027-02-01'], '2026-12-26');
    expect(l.from).toBeLessThan(d('2024-05-05'));
    expect(l.from).toBeGreaterThan(d('2024-04-15'));
    expect(l.to).toBeGreaterThan(d('2027-02-01'));
    expect(limitsOf(['2025-03-01'], [], '2026-12-26').to).toBeGreaterThan(d('2026-12-26'));
  });
  it('leave room for one run today', () => {
    expect(span(limitsOf(['2026-12-26'], [], '2026-12-26'))).toBeGreaterThanOrEqual(14);
  });
});

describe('zooming and panning', () => {
  const view = { from: d('2026-01-01'), to: d('2026-07-01') };
  it('keeps the date under the pointer in place', () => {
    const at = view.from + span(view) / 4;
    const z = zoom(view, limits, 0.5, at);
    expect(span(z)).toBeCloseTo(span(view) / 2);
    expect((at - z.from) / span(z)).toBeCloseTo(0.25);
  });
  it('stops at two weeks and at everything', () => {
    expect(span(zoom(view, limits, 0.0001))).toBeCloseTo(14);
    expect(zoom(view, limits, 1e6)).toEqual(limits);
  });
  it('pans without changing the zoom, up to the limits', () => {
    expect(pan(view, limits, -30)).toEqual({ from: view.from - 30, to: view.to - 30 });
    expect(pan(view, limits, -1e5)).toEqual({ from: limits.from, to: limits.from + span(view) });
    expect(pan(view, limits, 1e5)).toEqual({ from: limits.to - span(view), to: limits.to });
  });
  it('fixes a view after the limits shrink', () => {
    expect(clampView({ from: limits.from - 500, to: limits.to + 500 }, limits)).toEqual(limits);
  });
  it('starts with a length that ends today, or with every run', () => {
    const l = limitsOf(['2020-03-01'], ['2019-01-01', '2028-01-01'], '2026-12-26');
    const year = startView(365, l, '2020-03-01', '2026-12-26');
    expect(span(year)).toBeCloseTo(365);
    expect(year.to).toBeLessThan(d('2027-01-20'));
    const all = startView(null, l, '2020-03-01', '2026-12-26');
    expect(all.from).toBeLessThan(d('2020-03-01'));
    expect(all.from).toBeGreaterThan(d('2019-06-01'));
    expect(all.to).toBeGreaterThanOrEqual(d('2026-12-26'));
  });
});

describe('dateMarks', () => {
  const labels = (from: string, to: string, most = 6) => dateMarks({ from: d(from), to: d(to) }, most).map((m) => m.label);
  it('follow the zoom', () => {
    expect(labels('2026-12-01', '2026-12-15')).toEqual(['1 Dec', '5 Dec', '9 Dec', '13 Dec']);
    expect(labels('2026-12-01', '2026-12-30')).toEqual(['1 Dec', '8 Dec', '15 Dec', '22 Dec']);
    expect(labels('2025-12-15', '2026-04-10')).toEqual(['2026', 'Feb', 'Mar', 'Apr']);
    expect(labels('2019-06-01', '2026-04-10', 10)).toEqual(['2020', '2021', '2022', '2023', '2024', '2025', '2026']);
  });
  it('never crowd, at any zoom', () => {
    for (let days = 14; days < 9000; days *= 1.3) {
      const marks = dateMarks({ from: d('2010-02-03'), to: d('2010-02-03') + days }, 6);
      expect(marks.length, String(days)).toBeGreaterThan(1);
      expect(marks.length, String(days)).toBeLessThanOrEqual(6);
    }
  });
});

it('fits the score axis to the scores', () => {
  expect(scoreAxis([41.2, 48.9])).toEqual({ low: 40, high: 50, marks: [40, 42, 44, 46, 48, 50] });
  const one = scoreAxis([46]);
  expect(one.low).toBeLessThan(46);
  expect(one.high).toBeGreaterThan(46);
  expect(scoreAxis([20, 80]).marks.length).toBeLessThanOrEqual(7);
});

describe('trend', () => {
  const p = (day: number, score: number) => ({ day, score });
  it('is the median of the six weeks up to and including each run', () => {
    expect(trend([p(0, 40), p(10, 50), p(41, 44), p(42, 60)])).toEqual([[{ day: 41, score: 44 }, { day: 42, score: 50 }]]);
  });
  it('breaks where six weeks hold fewer than three runs', () => {
    expect(trend([p(0, 40), p(1, 40), p(2, 40), p(100, 50), p(101, 50), p(102, 50)]).map((s) => s.map((x) => x.day))).toEqual([[2], [102]]);
  });
  it('is the middle of two scores when their number is even, and empty without runs', () => {
    expect(trend([p(0, 40), p(1, 41), p(2, 45), p(3, 47)]).at(-1)!.at(-1)!.score).toBe(43);
    expect(trend([])).toEqual([]);
  });
});

it('shows race names that fit, primary races first', () => {
  const at = (x: number, primary = false) => ({ x, width: 80, primary });
  expect(chooseLabels([at(100), at(150, true), at(300)], 400)).toEqual([null, 110, 260]);
  // Names stay inside the graph.
  expect(chooseLabels([at(5), at(398)], 400)).toEqual([0, 320]);
  expect(chooseLabels([at(-10), at(410)], 400)).toEqual([null, null]);
});

it('finds the closest thing to a tap', () => {
  const points = [{ x: 10, y: 10 }, { x: 100, y: 50 }];
  expect(nearest(points, [60], 95, 60)).toEqual({ kind: 'run', index: 1 });
  expect(nearest(points, [60], 62, 200)).toEqual({ kind: 'race', index: 0 });
  // A run close to the finger wins over a race line behind it.
  expect(nearest(points, [102], 101, 52)).toEqual({ kind: 'run', index: 1 });
  expect(nearest(points, [60], 300, 50)).toEqual({ kind: 'run', index: 1 });
  expect(nearest([], [], 1, 1)).toBeNull();
});

describe('distance', () => {
  const ran = (date: string, km: number) => ({ date, meters: km * 1000 });
  it('adds up weeks from Sunday to Saturday, with the empty ones between', () => {
    // 2026-12-06 is a Sunday.
    const week = (date: string, km: number) => ({ day: dayOf(date), end: dayOf(date) + 7, km });
    expect(distances([ran('2026-12-05', 5), ran('2026-12-06', 10), ran('2026-12-12', 7.5), ran('2026-12-20', 3)], 'week', '2026-12-29')).toEqual([
      week('2026-11-29', 5), week('2026-12-06', 17.5), week('2026-12-13', 0), week('2026-12-20', 3), week('2026-12-27', 0),
    ]);
    expect(distances([], 'week', '2026-12-29')).toEqual([]);
  });
  it('adds up calendar months, across a year’s end', () => {
    expect(distances([ran('2025-11-30', 5), ran('2025-12-01', 10), ran('2025-12-31', 7.5), ran('2026-02-28', 3)], 'month', '2026-02-10')).toEqual([
      { day: dayOf('2025-11-01'), end: dayOf('2025-12-01'), km: 5 }, { day: dayOf('2025-12-01'), end: dayOf('2026-01-01'), km: 17.5 },
      { day: dayOf('2026-01-01'), end: dayOf('2026-02-01'), km: 0 }, { day: dayOf('2026-02-01'), end: dayOf('2026-03-01'), km: 3 },
    ]);
  });
  it('changes to months when weeks get narrow', () => {
    const [phone, computer] = [310, 900];
    expect([91, 200, 365].map((to) => periodFor({ from: 0, to }, phone))).toEqual(['week', 'week', 'month']);
    expect([91, 365, 730].map((to) => periodFor({ from: 0, to }, computer))).toEqual(['week', 'week', 'month']);
  });
  it('names a week or month', () => {
    const text = (from: string, end: string, period: 'week' | 'month') => periodText({ day: dayOf(from), end: dayOf(end), km: 1 }, period).replace(/\s/g, ' ');
    expect(text('2026-12-20', '2026-12-27', 'week')).toMatch(/^20 ?– ?26 Dec 2026$/);
    expect(text('2026-12-27', '2027-01-03', 'week')).toMatch(/^27 Dec 2026 – 2 Jan 2027$/);
    expect(text('2026-12-01', '2027-01-01', 'month')).toBe('Dec 2026');
  });
  it('counts weeks in steps of 10 km, with the round number in the higher one', () => {
    const weeks = (...kms: number[]) => kms.map((km, i) => ({ day: i * 7, end: i * 7 + 7, km }));
    expect(histogram(weeks(20, 10, 19.99, 45, 29.9))).toEqual([{ from: 10, count: 2 }, { from: 20, count: 2 }, { from: 30, count: 0 }, { from: 40, count: 1 }]);
    expect(histogram(weeks(0, 9.99))).toEqual([{ from: 0, count: 2 }]);
    expect(histogram([])).toEqual([]);
  });
  it('ends the axis at the most kilometres, without crowding it', () => {
    expect(distanceAxis(62.4)).toEqual([0, 20, 40, 62.4]);
    expect(distanceAxis(41)).toEqual([0, 10, 20, 30, 41]);
    expect(distanceAxis(3)).toEqual([0, 1, 2, 3]);
    expect(distanceAxis(312)).toEqual([0, 100, 200, 312]);
    expect(distanceAxis(0.4)).toEqual([0, 0.4]);
  });
});

import { describe, expect, it } from 'vitest';
import { readGarminFile } from '../src/shared/garminFile.ts';

const HEAD = 'Activity Type,Date,Favorite,Title,Distance,Calories,Time,Avg HR,Max HR,Avg Pace';
const file = (...rows: string[]) => [HEAD, ...rows].join('\r\n');
const ok = (text: string, unit: 'km' | 'mi' = 'km') => {
  const r = readGarminFile(text, unit);
  if ('problem' in r) throw new Error(r.problem);
  return r;
};

describe('readGarminFile', () => {
  it('reads runs and counts the rest', () => {
    const r = ok(`\uFEFF${file(
      'Running,2024-03-02 06:31:05,false,"Morning, easy ""run""","12.31","700","01:02:10","152","170","5:03"',
      'Walking,2024-03-02 18:00:00,false,"Walk","3.00","100","00:40:00","95","110","13:20"',
      'Trail Running,2024-03-01 07:00:00,false,"ריצת שטח, יער","8.00","500","00:59:59.6","--","--","7:30"',
      'Cycling,2024-02-28 07:00:00,false,"Ride","40.00","500","01:30:00","130","150","--"',
      'Running,someday,false,"Broken","8.00","500","00:59:00","140","150","7:30"',
    )}\r\n`);
    expect(r).toMatchObject({ others: 2, unreadable: 1 });
    expect(r.runs).toMatchObject([
      { name: 'Morning, easy "run"', start: Date.parse('2024-03-02T06:31:05Z') / 1000, offset: 0, meters: 12_310, seconds: 3730, heartRate: 152, maxHeartRate: 170 },
      { name: 'ריצת שטח, יער', meters: 8000, seconds: 3599.6, heartRate: null, maxHeartRate: null },
    ]);
  });
  it('finds columns by name, in any order', () => {
    const r = ok('Title,Time,Distance,Date,Activity Type\nA,00:50:00,10,2024-03-02 06:31:05,Running');
    expect(r.runs).toMatchObject([{ name: 'A', meters: 10_000, seconds: 3000, heartRate: null }]);
  });
  it('converts miles, and leaves track meters alone', () => {
    const r = ok(file('Running,2024-03-02 06:31:05,false,A,"6.21",0,00:50:00,150,1,8:03', 'Track Running,2024-03-03 06:31:05,false,B,"5,000",0,00:20:00,150,1,4:00'), 'mi');
    expect(r.runs.map((x) => Math.round(x.meters))).toEqual([9994, 5000]);
  });
  it('gives the same run the same id every time', () => {
    const row = 'Running,2024-03-02 06:31:05,false,A,10,0,00:50:00,150,1,5:00';
    expect(ok(file(row)).runs[0]!.id).toBe(ok(file('Running,2024-03-05 06:31:05,false,B,10,0,00:50:00,150,1,5:00', row)).runs[1]!.id);
    expect(ok(file(row, row)).runs).toHaveLength(1);
  });
  it('keeps line breaks inside quotes', () => {
    expect(ok(file('Running,2024-03-02 06:31:05,false,"A\nB",10,0,00:50:00,150,1,5:00')).runs).toMatchObject([{ name: 'A B' }]);
  });
  it.each([
    ['', 'columns'], ['<html>', 'columns'], ['סוג פעילות,תאריך\nריצה,2024', 'columns'],
    [file('Walking,2024-03-02 18:00:00,false,W,3,1,00:40:00,95,1,1'), 'no-runs'],
    [file('Running,02.03.2024,false,W,3,1,00:40:00,95,1,1'), 'unreadable'],
  ])('explains what is wrong with %j', (text, problem) => {
    expect(readGarminFile(text, 'km')).toEqual({ problem });
  });
});

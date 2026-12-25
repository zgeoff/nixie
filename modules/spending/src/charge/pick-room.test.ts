import { expect, test } from 'bun:test';
import { pickRoom } from './pick-room.ts';

test.each([
  {
    name: 'finds room when every period takes the whole amount',
    limits: { day: 5_000_000, week: null, month: 50_000_000 },
    used: { day: 1_000_000, week: 1_000_000, month: 1_000_000 },
    lostThrough: null,
    room: { kind: 'room' },
  },
  {
    name: 'lets a charge fill an allowance exactly',
    limits: { day: 5_000_000, week: null, month: null },
    used: { day: 4_000_000, week: 4_000_000, month: 4_000_000 },
    lostThrough: null,
    room: { kind: 'room' },
  },
  {
    name: 'refuses one millionth too many',
    limits: { day: 5_000_000, week: null, month: null },
    used: { day: 4_000_000 + 1, week: 4_000_000 + 1, month: 4_000_000 + 1 },
    lostThrough: null,
    room: { kind: 'no-room', period: 'day', resetsOn: '2026-11-05' },
  },
  {
    name: 'names the full period that ends last',
    limits: { day: 1_000_000, week: 2_000_000, month: 3_000_000 },
    used: { day: 1_000_000, week: 2_000_000, month: 2_000_000 },
    lostThrough: null,
    room: { kind: 'no-room', period: 'week', resetsOn: '2026-11-09' },
  },
  {
    name: 'gives no day when the tool is turned off',
    limits: { day: 0, week: null, month: 0 },
    used: { day: 0, week: 0, month: 0 },
    lostThrough: null,
    room: { kind: 'no-room', period: 'day', resetsOn: null },
  },
  {
    name: 'gives no day when the amount alone is over one allowance and another is full',
    limits: { day: 1_000_000 - 1, week: null, month: 1_000_000 },
    used: { day: 0, week: 0, month: 1_000_000 },
    lostThrough: null,
    room: { kind: 'no-room', period: 'day', resetsOn: null },
  },
  {
    name: "waits for the first new day, week and month after a charge it can't read",
    limits: { day: 5_000_000, week: null, month: 50_000_000 },
    used: { day: 0, week: 0, month: 0 },
    lostThrough: '2026-11-05',
    room: { kind: 'no-room', period: 'month', resetsOn: '2026-12-01' },
  },
  {
    name: "counts a day that started after the charge it can't read",
    limits: { day: 5_000_000, week: null, month: null },
    used: { day: 0, week: 0, month: 0 },
    lostThrough: '2026-11-03',
    room: { kind: 'room' },
  },
  {
    name: 'waits for a day after the one that a lost charge may carry in another zone',
    limits: { day: 5_000_000, week: null, month: null },
    used: { day: 0, week: 0, month: 0 },
    lostThrough: '2026-11-05',
    room: { kind: 'no-room', period: 'day', resetsOn: '2026-11-06' },
  },
] as const)('it $name', (row) => {
  const facts = {
    today: '2026-11-04',
    limits: row.limits,
    used: row.used,
    lostThrough: row.lostThrough,
  };

  expect(pickRoom(facts, 1_000_000)).toStrictEqual(row.room);
});

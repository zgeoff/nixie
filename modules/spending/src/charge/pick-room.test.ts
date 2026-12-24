import { expect, test } from 'bun:test';
import { pickRoom } from './pick-room.ts';

test.each([
  {
    name: 'finds room when every period takes the whole amount',
    limits: { day: 5_000_000, week: null, month: 50_000_000 },
    used: { day: 1_000_000, week: 1_000_000, month: 1_000_000 },
    room: { kind: 'room' },
  },
  {
    name: 'lets a charge fill an allowance exactly',
    limits: { day: 5_000_000, week: null, month: null },
    used: { day: 4_000_000, week: 4_000_000, month: 4_000_000 },
    room: { kind: 'room' },
  },
  {
    name: 'refuses one millionth too many',
    limits: { day: 5_000_000, week: null, month: null },
    used: { day: 4_000_000 + 1, week: 4_000_000 + 1, month: 4_000_000 + 1 },
    room: { kind: 'no-room', period: 'day', resetsOn: '2026-11-05' },
  },
  {
    name: 'names the full period that ends last',
    limits: { day: 1_000_000, week: 2_000_000, month: 3_000_000 },
    used: { day: 1_000_000, week: 2_000_000, month: 2_000_000 },
    room: { kind: 'no-room', period: 'week', resetsOn: '2026-11-09' },
  },
  {
    name: 'gives no day when the tool is turned off',
    limits: { day: 0, week: null, month: 0 },
    used: { day: 0, week: 0, month: 0 },
    room: { kind: 'no-room', period: 'day', resetsOn: null },
  },
  {
    name: 'gives no day when the amount alone is over one allowance and another is full',
    limits: { day: 1_000_000 - 1, week: null, month: 1_000_000 },
    used: { day: 0, week: 0, month: 1_000_000 },
    room: { kind: 'no-room', period: 'day', resetsOn: null },
  },
] as const)('it $name', (row) => {
  expect(
    pickRoom({ today: '2026-11-04', limits: row.limits, used: row.used }, 1_000_000),
  ).toStrictEqual(row.room);
});

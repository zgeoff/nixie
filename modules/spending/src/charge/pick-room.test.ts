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
    name: 'names the shortest of the periods that are full',
    limits: { day: 1_000_000, week: 2_000_000, month: 3_000_000 },
    used: { day: 1_000_000, week: 2_000_000, month: 3_000_000 },
    room: { kind: 'no-room', period: 'day', resetsOn: '2026-11-05' },
  },
  {
    name: 'names a longer period when the shorter one has room',
    limits: { day: 5_000_000, week: 2_000_000, month: 3_000_000 },
    used: { day: 0, week: 2_000_000, month: 3_000_000 },
    room: { kind: 'no-room', period: 'week', resetsOn: '2026-11-09' },
  },
] as const)('it $name', (row) => {
  const facts = { today: '2026-11-04', limits: row.limits, used: row.used };

  expect(pickRoom(facts, 1_000_000)).toStrictEqual(row.room);
});

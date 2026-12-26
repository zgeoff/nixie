import { expect, test } from 'bun:test';
import { pickHearings } from './pick-hearings.ts';

test.each([
  ['a wait that never woke', { windowMs: 600, lastWakeAtMs: null, lastWakeSetAtMs: null }, 1000],
  ['a wait whose window passed', { windowMs: 600, lastWakeAtMs: 400, lastWakeSetAtMs: 400 }, 1000],
  ['a wait inside its window', { windowMs: 600, lastWakeAtMs: 900, lastWakeSetAtMs: 900 }, 1500],
  [
    'a wait with a wake still to come',
    { windowMs: 600, lastWakeAtMs: 1200, lastWakeSetAtMs: 700 },
    1200,
  ],
  [
    'a wait that other news of the same look woke',
    { windowMs: 600, lastWakeAtMs: 1000, lastWakeSetAtMs: 1000 },
    1000,
  ],
  [
    'a wait whose held wake of an earlier look falls due now',
    { windowMs: 600, lastWakeAtMs: 1000, lastWakeSetAtMs: 700 },
    1600,
  ],
  ['a wait with no window', { windowMs: 0, lastWakeAtMs: 990, lastWakeSetAtMs: 990 }, 1000],
])('#pickHearings wakes the thread of %s as soon as its window allows', (_case, wait, wakeAtMs) => {
  expect(pickHearings([{ waitID: 'wait-1', ...wait }], 1000)).toStrictEqual([
    { wait: { waitID: 'wait-1', ...wait }, wakeAtMs },
  ]);
});

test('#pickHearings puts a wait that is ready before one inside its window', () => {
  const hearings = pickHearings(
    [
      { waitID: 'wait-1', windowMs: 600, lastWakeAtMs: 900, lastWakeSetAtMs: 900 },
      { waitID: 'wait-2', windowMs: 600, lastWakeAtMs: null, lastWakeSetAtMs: null },
    ],
    1000,
  );

  expect(hearings.map((hearing) => [hearing.wait.waitID, hearing.wakeAtMs])).toStrictEqual([
    ['wait-2', 1000],
    ['wait-1', 1500],
  ]);
});

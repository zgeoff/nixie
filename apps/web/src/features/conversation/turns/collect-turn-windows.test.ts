import { expect, test } from 'bun:test';
import { collectTurnWindows } from './collect-turn-windows.ts';

test.each([
  [[], false, [{}]],
  [[5000], false, [{}]],
  [[5000], true, [{ sinceMs: 5000 }]],
  [[1000, 5000], true, [{ sinceMs: 1000, untilMs: 5000 }, { sinceMs: 5000 }]],
  [[1000, 5000], false, [{ untilMs: 5000 }, { sinceMs: 5000 }]],
])('it covers pages that start at %p, with earlier ones left %p', (starts, hasEarlier, windows) => {
  expect(collectTurnWindows(starts, hasEarlier)).toStrictEqual(windows);
});

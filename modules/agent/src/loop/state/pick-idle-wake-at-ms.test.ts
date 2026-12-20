import { expect, test } from 'bun:test';
import { pickIdleWakeAtMs } from './pick-idle-wake-at-ms.ts';
import type { LoopRecord } from './types.ts';

function setupTest() {
  const ended: LoopRecord = {
    kind: 'turn-ended',
    seq: 1,
    eventID: 'e-1',
    erased: false,
    atMs: 1000,
    turnID: 't-1',
    outcome: 'finished',
    silent: false,
    omitted: false,
  };

  return { ended, idleWake: { afterMs: 5000, renderText: () => 'Still here?' } };
}

test('it gives the end of the wait after the last turn ended', () => {
  const ctx = setupTest();

  expect(pickIdleWakeAtMs([ctx.ended], ctx.idleWake)).toBe(6000);
});

test('it gives no time before the first turn', () => {
  const ctx = setupTest();

  expect(pickIdleWakeAtMs([], ctx.idleWake)).toBeNull();
});

test('it gives no time for a thread that sets no idle wake', () => {
  const ctx = setupTest();

  expect(pickIdleWakeAtMs([ctx.ended], undefined)).toBeNull();
});

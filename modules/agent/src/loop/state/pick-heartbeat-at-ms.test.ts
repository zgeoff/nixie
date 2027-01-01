import { expect, test } from 'bun:test';
import { pickHeartbeatAtMs } from './pick-heartbeat-at-ms.ts';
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

  return { ended, afterMs: 5000 };
}

test('it gives the end of the wait after the last turn ended', () => {
  const ctx = setupTest();

  expect(pickHeartbeatAtMs([ctx.ended], ctx.afterMs)).toBe(6000);
});

test('it gives the last time there is for a wait that ends past it', () => {
  const ctx = setupTest();

  expect(pickHeartbeatAtMs([ctx.ended], Number.MAX_SAFE_INTEGER * 60_000)).toBe(
    Number.MAX_SAFE_INTEGER,
  );
});

test('it gives no time before the first turn', () => {
  const ctx = setupTest();

  expect(pickHeartbeatAtMs([], ctx.afterMs)).toBeNull();
});

test('it gives no time for a thread that has no heartbeat', () => {
  const ctx = setupTest();

  expect(pickHeartbeatAtMs([ctx.ended], null)).toBeNull();
});

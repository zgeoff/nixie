import { expect, test } from 'bun:test';
import { readCutActionID } from './read-cut-action-id.ts';

function setupTest() {
  const timer = Promise.withResolvers<void>();
  const slept: { durationMs: number; signal: AbortSignal }[] = [];

  return {
    slept,
    ringTimer: timer.resolve,
    sleep: (durationMs: number, signal: AbortSignal) => {
      slept.push({ durationMs, signal });

      return timer.promise;
    },
  };
}

test('it gives up on an action that is stuck once 2 seconds are over', async () => {
  const ctx = setupTest();

  const reading = readCutActionID({
    readStarted: () => null,
    findAction: () => new Promise(() => {}),
    sleep: ctx.sleep,
  });

  ctx.ringTimer();

  const actionID = await reading;

  expect([actionID, ctx.slept.map((sleep) => sleep.durationMs)]).toStrictEqual([null, [2000]]);
});

test('it keeps the started action when the lookup outlasts the deadline', async () => {
  const ctx = setupTest();

  const reading = readCutActionID({
    readStarted: () => 'begun',
    findAction: () => new Promise(() => {}),
    sleep: ctx.sleep,
  });

  ctx.ringTimer();

  const actionID = await reading;

  expect(actionID).toBe('begun');
});

test('it drops the provisional ID when the lookup finds no committed action', async () => {
  const ctx = setupTest();

  const actionID = await readCutActionID({
    readStarted: () => 'rolled-back',
    findAction: () => Promise.resolve(null),
    sleep: ctx.sleep,
  });

  expect([actionID, ctx.slept[0]?.signal.aborted]).toStrictEqual([null, true]);
});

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
  const reading = readCutActionID({ findAction: () => new Promise(() => {}), sleep: ctx.sleep });

  ctx.ringTimer();

  const actionID = await reading;

  expect([actionID, ctx.slept.map((sleep) => sleep.durationMs)]).toStrictEqual([null, [2000]]);
});

test('it ends its wait once no action is found', async () => {
  const ctx = setupTest();

  const actionID = await readCutActionID({
    findAction: () => Promise.resolve(null),
    sleep: ctx.sleep,
  });

  expect([actionID, ctx.slept[0]?.signal.aborted]).toStrictEqual([null, true]);
});

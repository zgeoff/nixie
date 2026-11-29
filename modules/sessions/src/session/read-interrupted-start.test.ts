import { expect, test } from 'bun:test';
import {
  createTestStep,
  seedInterruptedStep,
  startTestActions,
} from '@heynixie/actions/test-utils';
import { readInterruptedStart } from './read-interrupted-start';

async function setupTest() {
  const actions = await startTestActions();
  const step = await createTestStep(actions.context);

  return { ...actions, step, taskID: step.lease.workID };
}

test('#readInterruptedStart reads where the first attempt of an interrupted step started', async () => {
  const ctx = await setupTest();

  await seedInterruptedStep(ctx, ctx.step);

  const start = await readInterruptedStart(ctx.context, {
    taskID: ctx.taskID,
    stepKey: ctx.step.stepKey,
  });

  expect(start).toBe(ctx.step.startSequence);
});

test('#readInterruptedStart reads the first start of a step that a dozen restarts interrupted', async () => {
  const ctx = await setupTest();

  for (let restart = 0; restart < 12; restart += 1) {
    await seedInterruptedStep(ctx, ctx.step);
  }

  const start = await readInterruptedStart(ctx.context, {
    taskID: ctx.taskID,
    stepKey: ctx.step.stepKey,
  });

  expect(start).toBe(ctx.step.startSequence);
});

test('#readInterruptedStart reads null for a step that no restart interrupted', async () => {
  const ctx = await setupTest();

  const start = await readInterruptedStart(ctx.context, {
    taskID: ctx.taskID,
    stepKey: ctx.step.stepKey,
  });

  expect(start).toBeNull();
});

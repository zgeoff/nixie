import { expect, test } from 'bun:test';
import { createTestStep, startTestActions } from '@heynixie/actions/test-utils';
import { writeRecords } from '@heynixie/log';
import { readInterruptedStart } from './read-interrupted-start';

async function setupTest() {
  const actions = await startTestActions();
  const step = await createTestStep(actions.context);

  return {
    ...actions,
    step,
    taskID: step.lease.workID,
    writeInterrupted: (stepKey: string) =>
      writeRecords(actions.context.log, [
        {
          kind: 'task.step_interrupted',
          definitions: { snapshotHash: 'sha256:test' },
          thread: step.lease.workID,
          payload: { taskID: step.lease.workID, stepKey },
        },
      ]),
  };
}

test('#readInterruptedStart reads where the interrupted attempt of the step started', async () => {
  const ctx = await setupTest();

  await ctx.writeInterrupted(ctx.step.stepKey);

  const start = await readInterruptedStart(ctx.context, {
    taskID: ctx.taskID,
    stepKey: ctx.step.stepKey,
  });

  expect(start).toBe(ctx.step.startSequence);
});

test('#readInterruptedStart reads null for a step that no restart interrupted', async () => {
  const ctx = await setupTest();

  await ctx.writeInterrupted('another-step');

  const start = await readInterruptedStart(ctx.context, {
    taskID: ctx.taskID,
    stepKey: ctx.step.stepKey,
  });

  expect(start).toBeNull();
});

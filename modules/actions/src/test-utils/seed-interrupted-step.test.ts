import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { createTestStep } from './create-test-step';
import { seedInterruptedStep } from './seed-interrupted-step';
import { startTestActions } from './start-test-actions';

function setupTest() {
  return startTestActions();
}

test('it interrupts the started step and starts the same step again', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);
  const rerun = await seedInterruptedStep(ctx, step);

  const entries = await readRecords(ctx.context.log, {
    afterSequence: 0,
    thread: step.lease.workID,
    kinds: ['task.step_interrupted', 'task.step_started'],
  });

  expect([
    rerun.stepKey,
    entries.map((entry) => [entry.record.kind, entry.record.payload['stepKey']]),
  ]).toStrictEqual([
    step.stepKey,
    [
      ['task.step_started', step.stepKey],
      ['task.step_interrupted', step.stepKey],
      ['task.step_started', step.stepKey],
    ],
  ]);
});

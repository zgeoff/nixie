import { expect, test } from 'bun:test';
import { createTestStep } from './create-test-step';
import { seedAmbiguousRetryAction } from './seed-ambiguous-retry-action';
import { startTestActions } from './start-test-actions';

function setupTest() {
  return startTestActions();
}

test('it seeds a pending action that an ambiguous attempt left with a retry scheduled', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);
  const seeded = await seedAmbiguousRetryAction(ctx.context, { step });

  expect(seeded).toMatchObject({
    status: 'pending',
    unknown_streak: 1,
    attempt_count: 1,
    task_id: step.lease.workID,
  });
});

import { expect, test } from 'bun:test';
import { buildMockPurchaseCall } from './build-mock-purchase-call';
import { createTestStep } from './create-test-step';
import { startTestActions } from './start-test-actions';

test('#buildMockPurchaseCall carries the amount in dollars in the arguments', async () => {
  const actions = await startTestActions();
  const step = await createTestStep(actions.context);

  const call = buildMockPurchaseCall(step, 4_500_000);

  expect(call).toMatchObject({
    arguments: { amount: 4.5 },
  });
});

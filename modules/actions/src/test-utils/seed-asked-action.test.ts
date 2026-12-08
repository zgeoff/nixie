import { expect, test } from 'bun:test';
import { readActionProposals } from '@heynixie/policy/action';
import { buildMockPurchaseCall } from './build-mock-purchase-call';
import { createTestStep } from './create-test-step';
import { seedAskedAction } from './seed-asked-action';
import { startTestActions } from './start-test-actions';

test('#seedAskedAction opens an action proposal for the call and queues no action', async () => {
  const actions = await startTestActions();
  const step = await createTestStep(actions.context);
  const asked = await seedAskedAction(actions.context, buildMockPurchaseCall(step, 6_000_000));
  const proposals = await readActionProposals(actions.writer.db);

  expect(proposals.map((row) => [row.shortID, row.outcome])).toStrictEqual([[asked.shortID, null]]);
});

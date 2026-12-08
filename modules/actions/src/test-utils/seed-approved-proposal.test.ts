import { expect, test } from 'bun:test';
import { readActionProposals } from '@heynixie/policy/action';
import { buildMockPurchaseCall } from './build-mock-purchase-call';
import { createTestStep } from './create-test-step';
import { seedApprovedProposal } from './seed-approved-proposal';
import { seedAskedAction } from './seed-asked-action';
import { startTestActions } from './start-test-actions';

function setupTest() {
  return startTestActions();
}

test('it closes the proposal with the short ID as approved', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);
  const asked = await seedAskedAction(ctx.context, buildMockPurchaseCall(step, 6_000_000));

  await seedApprovedProposal(ctx.context, asked.shortID);

  const proposals = await readActionProposals(ctx.writer.db);

  expect(proposals.map((row) => [row.shortID, row.outcome])).toStrictEqual([
    [asked.shortID, 'approved'],
  ]);
});

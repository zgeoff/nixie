import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { readActionProposals } from '@heynixie/policy/action';
import { buildMockPurchaseCall } from './build-mock-purchase-call';
import { createTestStep } from './create-test-step';
import { seedAskedAction } from './seed-asked-action';
import { seedDeclinedProposal } from './seed-declined-proposal';
import { startTestActions } from './start-test-actions';

function setupTest() {
  return startTestActions();
}

test('it closes the proposal with the short ID as declined', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);
  const asked = await seedAskedAction(ctx.context, buildMockPurchaseCall(step, 6_000_000));

  await seedDeclinedProposal(ctx.context, asked.shortID);

  const proposals = await readActionProposals(ctx.writer.db);

  const settled = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['proposals.settled'],
  });

  expect(proposals.map((row) => [row.shortID, row.outcome])).toStrictEqual([
    [asked.shortID, 'declined'],
  ]);

  expect(settled.map((entry) => entry.record.payload['outcome'])).toStrictEqual(['declined']);
});

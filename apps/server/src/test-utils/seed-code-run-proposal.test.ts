import { expect, test } from 'bun:test';
import { buildTestClient, createDeviceSession, startTestAPI } from '@heynixie/api/test-utils';
import { seedCodeRunProposal } from './seed-code-run-proposal';

async function setupTest() {
  const api = await startTestAPI();
  const owner = await createDeviceSession(api.context, 'laptop');

  return { api, client: buildTestClient(api.url, owner.token) };
}

test('it leaves a pending action proposal for a code.run call that names a skill and 2 files', async () => {
  const ctx = await setupTest();
  const seeded = await seedCodeRunProposal(ctx.api.context);
  const read = await ctx.client.approvals.readProposals({ proposalIDs: [seeded.shortID] });

  expect(read.proposals.map((entry) => [entry.proposal.kind, entry.proposal.state])).toStrictEqual([
    ['action', 'pending'],
  ]);
});

test('it records the call under the tool name it is given', async () => {
  const ctx = await setupTest();
  const seeded = await seedCodeRunProposal(ctx.api.context, 'notes.post');
  const read = await ctx.client.approvals.readProposals({ proposalIDs: [seeded.shortID] });

  expect(read.proposals.map((entry) => entry.body?.approveLabel)).toStrictEqual(['Run notes.post']);
});

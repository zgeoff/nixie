import { expect, test } from 'bun:test';
import { buildTestClient, createDeviceSession, startTestAPI } from '@heynixie/api/test-utils';
import { seedActionProposal } from './seed-action-proposal';

async function setupTest() {
  const api = await startTestAPI();
  const owner = await createDeviceSession(api.context, 'laptop');

  return { api, client: buildTestClient(api.url, owner.token) };
}

test('it leaves a pending action proposal that the approvals read returns', async () => {
  const ctx = await setupTest();

  const seeded = await seedActionProposal(ctx.api.context, {
    tool: 'notes.post',
    effects: ['send'],
    input: { text: 'Boats are in.' },
  });

  const read = await ctx.client.approvals.readProposals({ proposalIDs: [seeded.shortID] });

  expect(
    read.proposals.map((entry) => [entry.proposal.kind, entry.proposal.state, entry.body?.fields]),
  ).toStrictEqual([['action', 'pending', { text: 'Boats are in.' }]]);
});

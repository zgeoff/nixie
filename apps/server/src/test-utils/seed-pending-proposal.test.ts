import { expect, test } from 'bun:test';
import { createTestClient } from './create-test-client';
import { seedPendingProposal } from './seed-pending-proposal';
import { startInProcessNixie } from './start-in-process-nixie';

test('it leaves a pending mail proposal that the approvals list shows', async () => {
  const seeded = Promise.withResolvers<string>();

  const nixie = await startInProcessNixie({
    beforeStart: async (files) => {
      const seed = await seedPendingProposal(files);

      seeded.resolve(seed.proposalShortID);
    },
  });

  const api = await createTestClient(nixie);
  const shortID = await seeded.promise;
  const listed = await api.client.approvals.listItems();

  expect(
    listed.items.map((item) => [item.proposal.shortID, item.proposal.state, item.body?.fields]),
  ).toStrictEqual([[shortID, 'pending', { to: 'harbour@example.org' }]]);
});

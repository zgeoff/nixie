import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import type { MemoryTables } from '../types';
import { buildMockProvenance } from './build-mock-provenance';
import { seedMemoryProposal } from './seed-memory-proposal';
import { startTestMemory } from './start-test-memory';

async function setupTest() {
  const memory = await startTestMemory();

  return {
    memory,
    readProposals: () =>
      memory.writer.db
        .$extendTables<MemoryTables>()
        .selectFrom('memory_proposals')
        .select(['proposal_id', 'item_id', 'is_new_item', 'target_version', 'thread'])
        .execute(),
    readKinds: async () => {
      const entries = await readRecords(memory.log, { afterSequence: 0, limit: 20 });

      return entries.map((entry) => entry.record.kind);
    },
  };
}

test('it writes an open proposal for a new item, with the proposed record before it applies', async () => {
  const ctx = await setupTest();
  const seeded = await seedMemoryProposal(ctx.memory, { text: 'Keeps a rowing boat at the lake' });
  const proposals = await ctx.readProposals();
  const kinds = await ctx.readKinds();

  expect(proposals).toStrictEqual([
    {
      proposal_id: seeded.proposalID,
      item_id: seeded.itemID,
      is_new_item: 1,
      target_version: null,
      thread: 'conversation',
    },
  ]);

  expect(seeded.isNewItem).toBeTrue();
  expect(kinds).toContain('memory.proposed');
});

test('it makes the proposal edit the item it targets and use the thread it is given', async () => {
  const ctx = await setupTest();

  const item = await ctx.memory.store.remember({
    text: 'Keeps a rowing boat',
    provenance: buildMockProvenance(),
  });

  const seeded = await seedMemoryProposal(ctx.memory, {
    text: 'Keeps a rowing boat at the lake',
    target: item,
    thread: 'k3x9m2p7qa',
  });

  const proposals = await ctx.readProposals();

  expect(proposals).toStrictEqual([
    {
      proposal_id: seeded.proposalID,
      item_id: item.itemID,
      is_new_item: 0,
      target_version: item.version,
      thread: 'k3x9m2p7qa',
    },
  ]);
});

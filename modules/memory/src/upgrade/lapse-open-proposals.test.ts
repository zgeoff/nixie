import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { seedMemoryProposal } from '../test-utils/seed-memory-proposal';
import { seedOrphanedMemoryProposal } from '../test-utils/seed-orphaned-memory-proposal';
import { startTestMemory } from '../test-utils/start-test-memory';
import type { MemoryTables } from '../types';

async function setupTest() {
  const memory = await startTestMemory();

  return {
    memory,
    readSettlements: async () => {
      const entries = await readRecords(memory.log, {
        afterSequence: 0,
        kinds: ['proposals.settled'],
      });

      return entries.map((entry) => ({
        thread: entry.record.thread,
        fields: entry.record.erasable.status === 'readable' ? entry.record.erasable.fields : null,
      }));
    },
    readResolvedSequence: async (proposalID: string) => {
      const row = await memory.writer.db
        .$extendTables<MemoryTables>()
        .selectFrom('memory_proposals')
        .select('resolved_sequence')
        .where('proposal_id', '=', proposalID)
        .executeTakeFirstOrThrow();

      return row.resolved_sequence;
    },
  };
}

test("it puts the fact's text in the settlement that the proposer's thread receives", async () => {
  const ctx = await setupTest();

  await seedMemoryProposal(ctx.memory, { text: 'Grows chillies indoors' });

  await ctx.memory.store.lapseOpenProposals();

  const settlements = await ctx.readSettlements();

  expect(settlements).toStrictEqual([
    { thread: 'conversation', fields: { sentence: 'Grows chillies indoors' } },
  ]);
});

test('it lists a row whose shared proposal is gone with no short ID', async () => {
  const ctx = await setupTest();
  const proposal = await seedOrphanedMemoryProposal(ctx.memory, { text: 'Grows chillies indoors' });
  const listed = await ctx.memory.store.listOpenProposals();

  expect(listed).toStrictEqual([
    { proposalID: proposal.proposalID, shortID: null, operation: 'remember' },
  ]);
});

test('it closes a row whose shared proposal is gone', async () => {
  const ctx = await setupTest();
  const proposal = await seedOrphanedMemoryProposal(ctx.memory, { text: 'Grows chillies indoors' });

  await ctx.memory.store.lapseOpenProposals();

  const resolved = await ctx.readResolvedSequence(proposal.proposalID);

  expect(resolved).toBeNumber();
});

import { expect, test } from 'bun:test';
import { readRecords, withWriteTransaction } from '@heynixie/log/records';
import { seedMemoryProposal, seedProposalMerge } from '../test-utils/seed-memory-proposal';
import { startTestMemory } from '../test-utils/start-test-memory';
import { readMergedStakes } from './read-merged-stakes';

async function setupTest() {
  const memory = await startTestMemory();

  return {
    memory,
    open: () => seedMemoryProposal(memory, { text: 'Keeps a rowing boat at the lake' }),
    readStakes: (proposalID: string) =>
      withWriteTransaction(memory.writer, (tx) => readMergedStakes(tx, proposalID)),
    readMergeSequences: async () => {
      const merges = await readRecords(memory.log, {
        afterSequence: 0,
        kinds: ['memory.proposal_merged'],
      });

      return merges.map((entry) => entry.record.sequence);
    },
  };
}

test('it names each merged thread once, at the sequence of its first merge', async () => {
  const ctx = await setupTest();
  const opened = await ctx.open();

  await seedProposalMerge(ctx.memory, opened, 'task-1');
  await seedProposalMerge(ctx.memory, opened, 'task-2');
  await seedProposalMerge(ctx.memory, opened, 'task-1');

  const stakes = await ctx.readStakes(opened.proposalID);
  const sequences = await ctx.readMergeSequences();

  expect(stakes.map((stake) => stake.thread)).toStrictEqual(['task-1', 'task-2']);
  expect(stakes.map((stake) => stake.sequence)).toStrictEqual(sequences.slice(0, 2));
});

test('it names no thread for a proposal that nothing merged into', async () => {
  const ctx = await setupTest();
  const opened = await ctx.open();
  const awaited = await ctx.readStakes(opened.proposalID);

  expect(awaited).toStrictEqual([]);
});

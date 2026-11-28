import { expect, test } from 'bun:test';
import { readRecords, withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log';
import { buildProposalsProjection, readProposal } from '@heynixie/proposals';
import { buildMockSettlementDeps } from '@heynixie/proposals/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import { makeMemoryProposalHandler } from '../memory/make-memory-proposal-handler';
import { buildMockWriteCaller } from '../test-utils/build-mock-write-caller';
import { createProposal } from '../test-utils/create-proposal';
import { startTestMemory } from '../test-utils/start-test-memory';
import { mapMemoryProposalRecord } from './map-memory-proposal-record';
import { withdrawTaskProposalsInTransaction } from './withdraw-task-proposals-in-transaction';

async function setupTest() {
  const clock = createFakeClock({ startMs: Date.parse('2026-11-02T09:00:00Z') });

  const memory = await startTestMemory({ gate: { clock } });

  const deps = {
    log: memory.log,
    clock,
    definitions: () => ({ snapshotHash: 'sha256:test' }),
    handlers: new Map([
      [
        'memory' as const,
        makeMemoryProposalHandler({
          log: memory.log,
          definitions: () => ({ snapshotHash: 'sha256:test' }),
          readStore: () => null,
        }),
      ],
    ]),
    projection: buildProposalsProjection([mapMemoryProposalRecord]),
    ...buildMockSettlementDeps(),
    readDeferContext: () => Promise.resolve({ quietHours: null, zone: 'UTC' }),
    writeThreadRecord: async (
      tx: Parameters<typeof writeRecordsInTransaction>[0],
      input: Parameters<typeof writeRecordsInTransaction>[2][number],
    ) => {
      await writeRecordsInTransaction(tx, memory.log, [input]);
    },
  };

  return {
    memory,
    createTaskProposal: (taskID: string, text: string) =>
      createProposal(memory.store, {
        text,
        caller: buildMockWriteCaller({ origin: 'task', thread: taskID, taskID }),
      }),
    withdrawFor: (taskID: string) =>
      withWriteTransaction(memory.log.writer, (tx) =>
        withdrawTaskProposalsInTransaction(deps, tx, taskID),
      ),
    readState: async (proposalID: string) => {
      const row = await readProposal(memory.log.writer.db, proposalID);

      return row?.state;
    },
    readSettledOutcomes: async () => {
      const settled = await readRecords(memory.log, {
        afterSequence: 0,
        kinds: ['proposals.settled'],
      });

      return settled.map((entry) => entry.record.payload['outcome']);
    },
  };
}

test('it settles every open memory proposal of the task as withdrawn', async () => {
  const ctx = await setupTest();
  const first = await ctx.createTaskProposal('task-a', 'Swims at the lido on Fridays');
  const second = await ctx.createTaskProposal('task-a', 'Keeps bees on the allotment');

  await ctx.withdrawFor('task-a');

  const states = await Promise.all([
    ctx.readState(first.proposalID),
    ctx.readState(second.proposalID),
  ]);

  expect(states).toStrictEqual(['withdrawn', 'withdrawn']);
});

test('it reports the withdrawal as an outcome, as a lapse does', async () => {
  const ctx = await setupTest();

  await ctx.createTaskProposal('task-a', 'Swims at the lido on Fridays');
  await ctx.withdrawFor('task-a');

  const outcomes = await ctx.readSettledOutcomes();

  expect(outcomes).toStrictEqual(['withdrawn']);
});

test('it leaves the proposals of another task open', async () => {
  const ctx = await setupTest();
  const other = await ctx.createTaskProposal('task-b', 'Swims at the lido on Fridays');

  await ctx.withdrawFor('task-a');

  const state = await ctx.readState(other.proposalID);

  expect(state).toBe('pending');
});

test('it leaves a proposal of the conversation open', async () => {
  const ctx = await setupTest();
  const proposal = await createProposal(ctx.memory.store, { text: 'Swims at the lido on Fridays' });

  await ctx.withdrawFor('task-a');

  const state = await ctx.readState(proposal.proposalID);

  expect(state).toBe('pending');
});

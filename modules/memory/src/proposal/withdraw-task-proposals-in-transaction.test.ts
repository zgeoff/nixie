import { expect, test } from 'bun:test';
import {
  readRecords,
  withWriteTransaction,
  writeRecordsInTransaction,
} from '@heynixie/log/records';
import { answerProposal, buildProposalsProjection, readProposal } from '@heynixie/proposals';
import { buildMockSettlementDeps } from '@heynixie/proposals/test-utils';
import { isInboxRecord } from '@heynixie/tasks/inbox';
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
    deferProposal: (proposalID: string, actionHash: string) =>
      answerProposal(
        deps,
        {
          proposalID,
          actionHash,
          choice: 'defer',
          deferUntil: clock.now() + 24 * 60 * 60 * 1000,
          identityID: 'owner',
        },
        { family: 'memory' },
      ),
    readInboxSettlements: async () => {
      const settled = await readRecords(memory.log, {
        afterSequence: 0,
        kinds: ['proposals.settled'],
      });

      return settled.map((entry) => ({
        thread: entry.record.thread,
        isInbox: isInboxRecord(entry.record),
      }));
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

test('it settles the proposal in the inbox of the task that made it', async () => {
  const ctx = await setupTest();

  await ctx.createTaskProposal('task-a', 'Swims at the lido on Fridays');
  await ctx.withdrawFor('task-a');

  const settlements = await ctx.readInboxSettlements();

  expect(settlements).toStrictEqual([{ thread: 'task-a', isInbox: true }]);
});

test('it settles a deferred memory proposal of the task as withdrawn', async () => {
  const ctx = await setupTest();
  const proposal = await ctx.createTaskProposal('task-a', 'Swims at the lido on Fridays');

  await ctx.deferProposal(proposal.proposalID, proposal.actionHash);
  await ctx.withdrawFor('task-a');

  const state = await ctx.readState(proposal.proposalID);

  expect(state).toBe('withdrawn');
});

test('it keeps a shared proposal open when another task still proposes it', async () => {
  const ctx = await setupTest();
  const shared = await ctx.createTaskProposal('task-a', 'Swims at the lido on Fridays');

  await ctx.createTaskProposal('task-b', 'Swims at the lido on Fridays');
  await ctx.withdrawFor('task-a');

  const state = await ctx.readState(shared.proposalID);

  expect(state).toBe('pending');
});

test('it settles a shared proposal as withdrawn when its last proposer stops', async () => {
  const ctx = await setupTest();
  const shared = await ctx.createTaskProposal('task-a', 'Swims at the lido on Fridays');

  await ctx.createTaskProposal('task-b', 'Swims at the lido on Fridays');
  await ctx.withdrawFor('task-a');
  await ctx.withdrawFor('task-b');

  const state = await ctx.readState(shared.proposalID);

  expect(state).toBe('withdrawn');
});

test('it withdraws the new proposal of a restarted task that proposes what it withdrew from a shared one', async () => {
  const ctx = await setupTest();
  const shared = await ctx.createTaskProposal('task-a', 'Swims at the lido on Fridays');

  await ctx.createTaskProposal('task-b', 'Swims at the lido on Fridays');
  await ctx.withdrawFor('task-a');

  const again = await ctx.createTaskProposal('task-a', 'Swims at the lido on Fridays');

  await ctx.withdrawFor('task-a');

  const states = await Promise.all([
    ctx.readState(shared.proposalID),
    ctx.readState(again.proposalID),
  ]);

  expect([again.proposalID === shared.proposalID, ...states]).toStrictEqual([
    false,
    'pending',
    'withdrawn',
  ]);
});

import { expect, test } from 'bun:test';
import { proposalsProjection } from '@heynixie/api';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import {
  defaultGateLimits,
  defaultOwnerPronouns,
  makeMemoryProposalHandler,
  mapMemoryProposalRecord,
  memoryProjections,
  readMergedStakes,
  startMemoryStore,
} from '@heynixie/memory';
import { buildMockWriteCaller } from '@heynixie/memory/test-utils';
import {
  buildProposalsProjection,
  readProposal,
  withdrawStakeInTransaction,
} from '@heynixie/proposals';
import { buildMockSettlementDeps } from '@heynixie/proposals/test-utils';
import { writeStepCommit } from '@heynixie/tasks/runner';
import type { TasksTables } from '@heynixie/tasks/task';
import {
  seedDefinitionTask,
  seedOpenDefinitionRun,
  startTestTasks,
} from '@heynixie/tasks/test-utils';
import invariant from 'tiny-invariant';

async function setupTest() {
  const tasks = await startTestTasks();

  const log = {
    ...tasks.context.log,
    projections: [...tasks.context.log.projections, ...memoryProjections, proposalsProjection],
  };

  const context = { ...tasks.context, log };

  const store = await startMemoryStore({
    log,
    definitions: context.definitions,
    gate: {
      check: () =>
        Promise.resolve({
          verdict: 'unsure',
          reason: 'no checker is wired',
          model: 'no-checker',
          failure: 'error',
        }),
      clock: tasks.clock,
      defaultZone: 'UTC',
      limits: defaultGateLimits,
      ownerName: 'the owner',
      ownerPronouns: defaultOwnerPronouns,
      getPromptsInForce: () => ({ snapshotHash: 'sha256:test', prompts: {} }),
    },
  });

  tasks.defer(() => store.stop());

  const deps = {
    log,
    clock: tasks.clock,
    definitions: context.definitions,
    handlers: new Map([
      [
        'memory' as const,
        makeMemoryProposalHandler({
          log,
          definitions: context.definitions,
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
      await writeRecordsInTransaction(tx, log, [input]);
    },
  };

  const startTask = async (definitionID: string) => {
    const taskID = await seedDefinitionTask(
      { ...tasks, context },
      {
        definitionID,
        definitionHash: `${definitionID}-1`,
        version: { name: 'Water the tomatoes', persona: 'none' },
      },
    );

    const claim = await seedOpenDefinitionRun(context, {
      taskID,
      definitionID,
      definitionHash: `${definitionID}-1`,
    });

    return { taskID, claim };
  };

  return {
    startTask,
    remember: (text: string, taskID: string) =>
      store.writes.remember({
        text,
        caller: buildMockWriteCaller({ origin: 'task', thread: taskID, taskID }),
      }),
    withdrawStake: (proposalID: string, taskID: string) =>
      withWriteTransaction(log.writer, async (tx) => {
        const row = await readProposal(tx, proposalID);

        invariant(row, 'the proposal is open');

        const stakes = await readMergedStakes(tx, proposalID);

        await withdrawStakeInTransaction(deps, tx, {
          row,
          caller: taskID,
          mergedThreads: stakes.map((stake) => stake.thread),
          byProposer: true,
        });
      }),
    commitWait: (claim: Awaited<ReturnType<typeof startTask>>['claim'], proposalID: string) =>
      writeStepCommit(context, claim, {
        next: 'wait',
        records: [],
        acknowledged: [],
        waits: [{ proposalID }],
      }),
    readWaits: () =>
      log.writer.db.$extendTables<TasksTables>().selectFrom('task_waits').selectAll().execute(),
  };
}

test('it opens no wait on a shared proposal that its task withdrew from before its step committed', async () => {
  const ctx = await setupTest();
  const first = await ctx.startTask('water-the-tomatoes');
  const second = await ctx.startTask('prune-the-roses');
  const opened = await ctx.remember('Keeps a rowing boat at the lake', first.taskID);

  invariant(opened.status === 'proposed', 'the first write opened a proposal');

  await ctx.remember('Keeps a rowing boat at the lake', second.taskID);
  await ctx.withdrawStake(opened.proposalID, first.taskID);
  await ctx.commitWait(first.claim, opened.proposalID);

  const waits = await ctx.readWaits();

  expect(waits).toStrictEqual([
    expect.objectContaining({ proposal_id: opened.proposalID, wait_state: 'released' }),
  ]);
});

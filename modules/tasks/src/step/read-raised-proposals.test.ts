import { expect, test } from 'bun:test';
import { withWriteTransaction } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { writeThreadRecordInTransaction } from '../inbox/write-thread-record-in-transaction';
import { claimTask } from '../task/projection/claim-task';
import { runTaskStep } from '../task/run-task-step';
import { createTestClaim } from '../test-utils/create-test-claim';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { readRaisedProposals } from './read-raised-proposals';

async function setupTest() {
  const tasks = await startTestTasks();

  return {
    ...tasks,
    writeProposed: (thread: string, proposalID: string, family: 'skill' | 'action' = 'skill') =>
      withWriteTransaction(tasks.writer, (tx) =>
        writeThreadRecordInTransaction(tx, tasks.context, {
          kind: 'proposals.proposed',
          definitions: tasks.context.definitions(),
          thread,
          payload: {
            proposalID,
            shortID: proposalID,
            family,
            kind: 'internal_change',
            cause: 'skill_write',
            riskClass: 'routine',
            actionHash: 'hash',
            ruleHash: null,
            thread,
            taskID: thread,
            lapsesAt: 1000,
            deadlineAt: null,
            sameThing: null,
            replaces: null,
          },
        }),
      ),
  };
}

test('it reads the proposals that the task raised after its step started, in order', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await ctx.writeProposed(taskID, 'proposal-a');
  await ctx.writeProposed('another-task', 'proposal-b');
  await ctx.writeProposed(taskID, 'proposal-c');

  const awaited1 = await readRaisedProposals(ctx.context, taskID, claim);

  expect(awaited1).toStrictEqual(['proposal-a', 'proposal-c']);
});

test('it leaves out a proposal that the task raised before its step started', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await ctx.writeProposed(taskID, 'proposal-a');

  const awaited2 = await readRaisedProposals(ctx.context, taskID, {
    stepKey: 'a step with no start',
    startSequence: Number.MAX_SAFE_INTEGER,
  });

  expect(awaited2).toStrictEqual([]);
});

test('it reads the proposals that an earlier attempt of the step raised when that attempt ended held', async () => {
  const ctx = await setupTest();
  const held = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = held.lease.workID;

  await runTaskStep(ctx.context, held, {
    runStep: async () => {
      await ctx.writeProposed(taskID, 'proposal-a');

      return { next: 'continue', records: [], acknowledged: [], isHeld: true };
    },
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 0,
    maxRetryDelayMs: 0,
  });

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  await ctx.writeProposed(taskID, 'proposal-b');

  const awaited = await readRaisedProposals(ctx.context, taskID, claim);

  expect(awaited).toStrictEqual(['proposal-a', 'proposal-b']);
});

test('it leaves out the proposals of an earlier attempt of the step that failed', async () => {
  const ctx = await setupTest();
  const failed = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = failed.lease.workID;

  await runTaskStep(ctx.context, failed, {
    runStep: async () => {
      await ctx.writeProposed(taskID, 'proposal-a');

      throw new Error('the model API refused the request');
    },
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 0,
    maxRetryDelayMs: 0,
  });

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim);

  await ctx.writeProposed(taskID, 'proposal-b');

  const awaited = await readRaisedProposals(ctx.context, taskID, claim);

  expect({ stepKey: claim.stepKey, awaited }).toStrictEqual({
    stepKey: failed.stepKey,
    awaited: ['proposal-b'],
  });
});

test('it reads an action proposal beside a skill proposal', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await ctx.writeProposed(taskID, 'proposal-a', 'action');
  await ctx.writeProposed(taskID, 'proposal-b');

  const awaited3 = await readRaisedProposals(ctx.context, taskID, claim);

  expect(awaited3).toStrictEqual(['proposal-a', 'proposal-b']);
});

test('it reads no proposal of the conversation, which reads a settlement in its next turn', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  await ctx.writeProposed('conversation', 'proposal-a');

  const awaited4 = await readRaisedProposals(ctx.context, 'conversation', claim);

  expect(awaited4).toStrictEqual([]);
});

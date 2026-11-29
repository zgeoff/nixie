import { expect, test } from 'bun:test';
import { withWriteTransaction } from '@heynixie/log';
import { writeThreadRecordInTransaction } from '../inbox/write-thread-record-in-transaction';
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

  const awaited1 = await readRaisedProposals(ctx.context, taskID, claim.startSequence);

  expect(awaited1).toStrictEqual(['proposal-a', 'proposal-c']);
});

test('it leaves out a proposal that the task raised before its step started', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await ctx.writeProposed(taskID, 'proposal-a');

  const awaited2 = await readRaisedProposals(ctx.context, taskID, Number.MAX_SAFE_INTEGER);

  expect(awaited2).toStrictEqual([]);
});

test('it leaves out an action proposal, which the action outcome answers in place of a settlement', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await ctx.writeProposed(taskID, 'proposal-a', 'action');
  await ctx.writeProposed(taskID, 'proposal-b');

  const awaited3 = await readRaisedProposals(ctx.context, taskID, claim.startSequence);

  expect(awaited3).toStrictEqual(['proposal-b']);
});

test('it reads no proposal of the conversation, which reads a settlement in its next turn', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  await ctx.writeProposed('conversation', 'proposal-a');

  const awaited4 = await readRaisedProposals(ctx.context, 'conversation', claim.startSequence);

  expect(awaited4).toStrictEqual([]);
});

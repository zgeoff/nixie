import { expect, test } from 'bun:test';
import { withWriteTransaction } from '@heynixie/log';
import { writeThreadRecordInTransaction } from '../inbox/write-thread-record-in-transaction';
import { createTestClaim } from '../test-utils/create-test-claim';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { conversationTaskID } from '../utils/conversation-task-id';
import { readWaitProposalIDs } from './read-wait-proposal-ids';

async function setupTest() {
  const tasks = await startTestTasks();

  return {
    ...tasks,
    writeProposed: (thread: string, proposalID: string, family: 'skill' | 'action') =>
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

test('it keeps a listed proposal once, and one that no record names', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await ctx.writeProposed(taskID, 'proposal-a', 'skill');

  const ids = await readWaitProposalIDs(ctx.writer.db, taskID, {
    waits: [
      { proposalID: 'proposal-a' },
      { proposalID: 'proposal-a' },
      { proposalID: 'proposal-b' },
    ],
  });

  expect(ids).toStrictEqual(['proposal-a', 'proposal-b']);
});

test('it leaves out a listed action proposal', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await ctx.writeProposed(taskID, 'proposal-a', 'action');
  await ctx.writeProposed(taskID, 'proposal-b', 'skill');

  const ids = await readWaitProposalIDs(ctx.writer.db, taskID, {
    waits: [{ proposalID: 'proposal-a' }, { proposalID: 'proposal-b' }],
  });

  expect(ids).toStrictEqual(['proposal-b']);
});

test('it leaves out a listed proposal that the conversation raised', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  await ctx.writeProposed(conversationTaskID, 'proposal-a', 'skill');

  const ids = await readWaitProposalIDs(ctx.writer.db, claim.lease.workID, {
    waits: [{ proposalID: 'proposal-a' }],
  });

  expect(ids).toStrictEqual([]);
});

test('it reads no wait for the conversation task', async () => {
  const ctx = await setupTest();

  const ids = await readWaitProposalIDs(ctx.writer.db, conversationTaskID, {
    waits: [{ proposalID: 'proposal-a' }],
  });

  expect(ids).toStrictEqual([]);
});

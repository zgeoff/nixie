import { expect, test } from 'bun:test';
import { readRecords, runProjectionRebuild, withWriteTransaction } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { createConversationTask } from '../../conversation/create-conversation-task';
import { readInbox } from '../../inbox/read-inbox';
import { writeThreadRecordInTransaction } from '../../inbox/write-thread-record-in-transaction';
import { writeStepCommit } from '../../step/write-step-commit';
import { createTestClaim } from '../../test-utils/create-test-claim';
import { startTestTasks } from '../../test-utils/start-test-tasks';
import { writeTestTaskMessage } from '../../test-utils/write-test-task-message';
import type { TasksTables } from '../../types';
import { conversationTaskID } from '../../utils/conversation-task-id';
import { createSystemTask } from '../create-system-task';
import { claimTask } from '../projection/claim-task';
import { writeInboxRecords } from '../projection/write-inbox-records';
import { writeTaskControl } from '../write-task-control';
import { probeOpenWait } from './probe-open-wait';

interface Settlement {
  readonly proposalID: string;
  readonly outcome: string;
  readonly byProposer?: boolean;
  readonly family?: 'skill' | 'action';
}

async function setupTest() {
  const tasks = await startTestTasks();

  const db = tasks.writer.db.$extendTables<TasksTables>();

  return {
    ...tasks,
    db,
    readWaits: () =>
      db
        .selectFrom('task_waits')
        .select(['proposal_id', 'wait_state'])
        .orderBy('opened_sequence')
        .execute(),
    readState: async (taskID: string) => {
      const task = await db
        .selectFrom('tasks')
        .select('state')
        .where('task_id', '=', taskID)
        .executeTakeFirstOrThrow();

      return task.state;
    },
    writeProposerLeft: (taskID: string, proposalID: string) =>
      withWriteTransaction(tasks.writer, (tx) =>
        writeThreadRecordInTransaction(tx, tasks.context, {
          kind: 'proposals.proposer_left',
          definitions: tasks.context.definitions(),
          thread: taskID,
          payload: { proposalID },
        }),
      ),
    writeOwnerMessage: (taskID: string) =>
      writeInboxRecords(tasks.context, [
        { kind: 'owner_message', definitions: tasks.context.definitions(), thread: taskID },
      ]),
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
    writeSettlement: (thread: string, settlement: Settlement) =>
      withWriteTransaction(tasks.writer, (tx) =>
        writeThreadRecordInTransaction(tx, tasks.context, {
          kind: 'proposals.settled',
          definitions: tasks.context.definitions(),
          thread,
          payload: {
            proposalID: settlement.proposalID,
            shortID: settlement.proposalID,
            family: settlement.family ?? 'skill',
            outcome: settlement.outcome,
            answeredBy: null,
            usedBy: null,
            detail: null,
            task: null,
            replaced: null,
            byProposer: settlement.byProposer ?? false,
          },
        }),
      ),
  };
}

test('it wakes a task once on the approval of its one proposal, then leaves it idle in waiting with nothing unread and no open wait', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }],
  });

  const awaited1 = await ctx.readState(taskID);

  expect(awaited1).toBe('waiting');

  const awaited2 = await ctx.readWaits();

  expect(awaited2).toStrictEqual([{ proposal_id: 'proposal-a', wait_state: 'open' }]);

  await ctx.writeSettlement(taskID, { proposalID: 'proposal-a', outcome: 'approved' });

  const awaited3 = await ctx.readState(taskID);

  expect(awaited3).toBe('ready');

  const awaited4 = await ctx.readWaits();

  expect(awaited4).toStrictEqual([{ proposal_id: 'proposal-a', wait_state: 'answered' }]);

  const woken = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(woken);

  const inbox = await readInbox(ctx.context, taskID);

  await writeStepCommit(ctx.context, woken, {
    next: 'wait',
    records: [],
    acknowledged: inbox.map((record) => record.sequence),
  });

  const awaited5 = await ctx.readState(taskID);

  expect(awaited5).toBe('waiting');

  const awaited6 = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  expect(awaited6).toBeNull();
});

test('it wakes a task whose proposal lapsed, and answers its wait', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }],
  });

  await ctx.writeSettlement(taskID, { proposalID: 'proposal-a', outcome: 'lapsed' });

  const awaited7 = await ctx.readState(taskID);

  expect(awaited7).toBe('ready');

  const awaited8 = await ctx.readWaits();

  expect(awaited8).toStrictEqual([{ proposal_id: 'proposal-a', wait_state: 'answered' }]);
});

test('it releases the wait of a proposal that its task withdrew, and leaves the task idle in waiting with nothing unread and no open wait', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }],
  });

  await ctx.writeSettlement(taskID, {
    proposalID: 'proposal-a',
    outcome: 'withdrawn',
    byProposer: true,
  });

  const awaited9 = await ctx.readWaits();

  expect(awaited9).toStrictEqual([{ proposal_id: 'proposal-a', wait_state: 'released' }]);

  const awaited10 = await ctx.readState(taskID);

  expect(awaited10).toBe('waiting');
});

test('it wakes a task whose waited proposal another party withdrew', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }],
  });

  await ctx.writeSettlement(taskID, {
    proposalID: 'proposal-a',
    outcome: 'withdrawn',
    byProposer: false,
  });

  const state = await ctx.readState(taskID);

  expect(state).toBe('ready');
});

test('it keeps a task waiting when its proposer withdraws one proposal and another wait is open', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }, { proposalID: 'proposal-b' }],
  });

  await ctx.writeSettlement(taskID, {
    proposalID: 'proposal-a',
    outcome: 'withdrawn',
    byProposer: true,
  });

  const state = await ctx.readState(taskID);

  expect(state).toBe('waiting');
});

test('it leaves a task idle in waiting when it leaves the one proposal it waited on', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }],
  });

  await ctx.writeProposerLeft(taskID, 'proposal-a');

  const state = await ctx.readState(taskID);

  expect(state).toBe('waiting');
});

test('it wakes a task that waits on its action proposal when the proposal lapses before an action is queued', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'send the invoice');

  const taskID = claim.lease.workID;

  await ctx.writeProposed(taskID, 'proposal-a', 'action');

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }],
  });

  await ctx.writeSettlement(taskID, {
    proposalID: 'proposal-a',
    outcome: 'lapsed',
    family: 'action',
  });

  const awaited22 = await ctx.readWaits();

  expect(awaited22).toStrictEqual([{ proposal_id: 'proposal-a', wait_state: 'answered' }]);

  const awaited23 = await ctx.readState(taskID);

  expect(awaited23).toBe('ready');
});

test('it wakes a task that waits on a skill proposal the conversation raised, when the proposal is approved', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await ctx.writeProposed(conversationTaskID, 'proposal-a', 'skill');

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }],
  });

  await ctx.writeSettlement(conversationTaskID, { proposalID: 'proposal-a', outcome: 'approved' });

  const awaited24 = await ctx.readWaits();

  expect(awaited24).toStrictEqual([{ proposal_id: 'proposal-a', wait_state: 'answered' }]);

  const awaited25 = await ctx.readState(taskID);

  expect(awaited25).toBe('ready');
});

test('it opens a wait already released for a proposal that its task left before the step committed, and leaves the task idle in waiting', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await ctx.writeProposerLeft(taskID, 'proposal-a');

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }],
  });

  const awaited19 = await ctx.readWaits();

  expect(awaited19).toStrictEqual([{ proposal_id: 'proposal-a', wait_state: 'released' }]);

  const awaited20 = await ctx.readState(taskID);

  expect(awaited20).toBe('waiting');
});

test('it keeps a task waiting while one of the proposals its step listed is still open', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await ctx.writeProposerLeft(taskID, 'proposal-a');

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }, { proposalID: 'proposal-b' }],
  });

  const awaited21 = await ctx.readState(taskID);

  expect(awaited21).toBe('waiting');
});

test('it releases the wait of a task that stops while it waits', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }],
  });

  await writeTaskControl(ctx.context, { taskID, control: 'stop' });

  const awaited11 = await ctx.readWaits();

  expect(awaited11).toStrictEqual([{ proposal_id: 'proposal-a', wait_state: 'released' }]);
});

test('it opens one wait for a proposal that a step lists twice', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }, { proposalID: 'proposal-a' }],
  });

  const opened = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['task.wait_opened'],
  });

  expect(opened).toHaveLength(1);

  const awaited12 = await ctx.readWaits();

  expect(awaited12).toStrictEqual([{ proposal_id: 'proposal-a', wait_state: 'open' }]);
});

test('it opens a wait already answered for a proposal that settled before the step committed', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await ctx.writeSettlement(taskID, { proposalID: 'proposal-a', outcome: 'approved' });

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }],
  });

  const awaited13 = await ctx.readWaits();

  expect(awaited13).toStrictEqual([{ proposal_id: 'proposal-a', wait_state: 'answered' }]);

  const awaited14 = await ctx.readState(taskID);

  expect(awaited14).toBe('ready');
});

test('it releases the waits of a step that ends the task as done', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  await writeStepCommit(ctx.context, claim, {
    next: 'done',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }],
  });

  const awaited15 = await ctx.readWaits();

  expect(awaited15).toStrictEqual([{ proposal_id: 'proposal-a', wait_state: 'released' }]);
});

test('it rebuilds the waits table equal to the live one', async () => {
  const ctx = await setupTest();
  const first = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = first.lease.workID;

  await writeStepCommit(ctx.context, first, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [
      { proposalID: 'proposal-a' },
      { proposalID: 'proposal-b' },
      { proposalID: 'proposal-a' },
    ],
  });

  await ctx.writeSettlement(taskID, { proposalID: 'proposal-a', outcome: 'declined' });

  const live = await ctx.db.selectFrom('task_waits').selectAll().orderBy('wait_id').execute();

  await runProjectionRebuild(ctx.context.log);

  const rebuilt = await ctx.db.selectFrom('task_waits').selectAll().orderBy('wait_id').execute();

  expect(live.map((row) => row.wait_state)).toIncludeSameMembers(['answered', 'open']);
  expect(rebuilt).toStrictEqual(live);
});

test('it wakes a task that no message wakes once, when the reply it waits on arrives', async () => {
  const ctx = await setupTest();

  const messaging = {
    directory: [
      {
        taskID: 'planner',
        name: 'Planner',
        brief: 'Plans the week.',
        wakeable: false,
        speaker: 'plain_task' as const,
      },
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation' as const,
      },
    ],
    hopLimit: 20,
  };

  await createSystemTask(ctx.context, 'planner');
  await createConversationTask(ctx.context);

  const planner = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(planner);

  const question = await writeTestTaskMessage(ctx.context, messaging, {
    from: 'planner',
    to: 'conversation',
    kind: 'question',
    body: 'Is Tuesday free?',
    replyTo: null,
    onBehalfOf: [],
    wake: true,
  });

  invariant(question.status === 'sent');

  await writeStepCommit(ctx.context, planner, { next: 'wait', records: [], acknowledged: [] });

  const before = await ctx.readState('planner');

  expect(before).toBe('waiting');

  const conversation = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(conversation);

  const reply = await writeTestTaskMessage(ctx.context, messaging, {
    from: 'conversation',
    to: 'planner',
    kind: 'reply',
    body: 'Tuesday is free.',
    replyTo: question.messageID,
    onBehalfOf: [],
    wake: true,
  });

  expect(reply).toStrictEqual(
    expect.objectContaining({ status: 'sent', woke: true, hold: 'none' }),
  );

  const after = await ctx.readState('planner');

  expect(after).toBe('ready');

  const woken = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(woken);

  const inbox = await readInbox(ctx.context, 'planner');

  await writeStepCommit(ctx.context, woken, {
    next: 'wait',
    records: [],
    acknowledged: inbox.map((record) => record.sequence),
  });

  const settled = await ctx.readState('planner');

  expect(settled).toBe('waiting');

  const again = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  expect(again).toBeNull();
});

test('it counts a proposal wait and a question wait as open waits, and neither once answered', async () => {
  const ctx = await setupTest();

  const messaging = {
    directory: [
      {
        taskID: 'planner',
        name: 'Planner',
        brief: 'Plans the week.',
        wakeable: true,
        speaker: 'plain_task' as const,
      },
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation' as const,
      },
    ],
    hopLimit: 20,
  };

  await createSystemTask(ctx.context, 'planner');
  await createConversationTask(ctx.context);

  const planner = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(planner);

  const question = await writeTestTaskMessage(ctx.context, messaging, {
    from: 'planner',
    to: 'conversation',
    kind: 'question',
    body: 'Is Tuesday free?',
    replyTo: null,
    onBehalfOf: [],
    wake: true,
  });

  invariant(question.status === 'sent');

  const awaited16 = await probeOpenWait(ctx.writer.db, 'planner');

  expect(awaited16).toBeTrue();

  await writeStepCommit(ctx.context, planner, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }],
  });

  const conversation = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(conversation);

  await writeTestTaskMessage(ctx.context, messaging, {
    from: 'conversation',
    to: 'planner',
    kind: 'reply',
    body: 'Tuesday is free.',
    replyTo: question.messageID,
    onBehalfOf: [],
    wake: true,
  });

  const awaited17 = await probeOpenWait(ctx.writer.db, 'planner');

  expect(awaited17).toBeTrue();

  await ctx.writeSettlement('planner', { proposalID: 'proposal-a', outcome: 'approved' });

  const awaited18 = await probeOpenWait(ctx.writer.db, 'planner');

  expect(awaited18).toBeFalse();
});

test('it leaves a task idle in waiting when it left the one proposal it waited on while a step ran', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }],
  });

  await ctx.writeOwnerMessage(taskID);

  const woken = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(woken);

  const inbox = await readInbox(ctx.context, taskID);

  await ctx.writeProposerLeft(taskID, 'proposal-a');

  await writeStepCommit(ctx.context, woken, {
    next: 'wait',
    records: [],
    acknowledged: inbox.map((record) => record.sequence),
  });

  const state = await ctx.readState(taskID);

  expect(state).toBe('waiting');
});

test('it readies a task whose waited proposal a settlement on the conversation thread answered while a step ran', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await ctx.writeProposed(conversationTaskID, 'proposal-a', 'skill');

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }],
  });

  await ctx.writeOwnerMessage(taskID);

  const woken = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(woken);

  const inbox = await readInbox(ctx.context, taskID);

  await ctx.writeSettlement(conversationTaskID, { proposalID: 'proposal-a', outcome: 'approved' });

  await writeStepCommit(ctx.context, woken, {
    next: 'wait',
    records: [],
    acknowledged: inbox.map((record) => record.sequence),
  });

  const state = await ctx.readState(taskID);

  expect(state).toBe('ready');
});

test('it leaves a task idle in waiting when its step read the settlement of a proposal it lists as a wait', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await ctx.writeSettlement(taskID, { proposalID: 'proposal-a', outcome: 'approved' });

  const inbox = await readInbox(ctx.context, taskID);

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: inbox.map((record) => record.sequence),
    waits: [{ proposalID: 'proposal-a' }],
  });

  const state = await ctx.readState(taskID);

  expect(state).toBe('waiting');
});

test('it wakes a task whose waited proposal the conversation that raised it withdrew', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await ctx.writeProposed(conversationTaskID, 'proposal-a', 'skill');

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }],
  });

  await ctx.writeSettlement(conversationTaskID, {
    proposalID: 'proposal-a',
    outcome: 'withdrawn',
    byProposer: true,
  });

  const state = await ctx.readState(taskID);

  expect(state).toBe('ready');
});

test('it records the wake of a task on the tasks table among the changes of a settlement on the conversation thread', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the notes');

  const taskID = claim.lease.workID;

  await ctx.writeProposed(conversationTaskID, 'proposal-a', 'skill');

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }],
  });

  await ctx.writeSettlement(conversationTaskID, { proposalID: 'proposal-a', outcome: 'approved' });

  const records = await readRecords(ctx.context.log, { afterSequence: 0 });

  const settlement = records.findLast((entry) => entry.record.kind === 'proposals.settled');

  invariant(settlement);

  expect(settlement.changes).toContainEqual(
    expect.objectContaining({ projection: 'tasks', key: taskID }),
  );
});

test('it keeps a task waiting on its approved action proposal until the action has run', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'send the invoice');

  const taskID = claim.lease.workID;

  await ctx.writeProposed(taskID, 'proposal-a', 'action');

  await ctx.writeSettlement(taskID, {
    proposalID: 'proposal-a',
    outcome: 'approved',
    family: 'action',
  });

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }],
  });

  const state = await ctx.readState(taskID);

  expect(state).toBe('waiting');
});

test('it puts the lapse of an action proposal in the inbox of the task that waits on it', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'send the invoice');

  const taskID = claim.lease.workID;

  await ctx.writeProposed(taskID, 'proposal-a', 'action');

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    waits: [{ proposalID: 'proposal-a' }],
  });

  await ctx.writeSettlement(taskID, {
    proposalID: 'proposal-a',
    outcome: 'lapsed',
    family: 'action',
  });

  const inbox = await readInbox(ctx.context, taskID);

  expect(inbox).toStrictEqual([
    expect.objectContaining({
      kind: 'proposals.settled',
      payload: expect.objectContaining({ proposalID: 'proposal-a', outcome: 'lapsed' }),
    }),
  ]);
});

import { expect, onTestFinished, test } from 'bun:test';
import { readRecords, withWriteTransaction } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { readInbox } from '../inbox/read-inbox';
import { writeThreadRecordInTransaction } from '../inbox/write-thread-record-in-transaction';
import { setFaultPointHandler } from '../lease/set-fault-point-handler';
import { claimTask } from '../task/projection/claim-task';
import { writeInboxRecords } from '../task/projection/write-inbox-records';
import { writeTaskControl } from '../task/write-task-control';
import { buildStartedDirectory } from '../test-utils/build-started-directory';
import { createTestClaim } from '../test-utils/create-test-claim';
import { seedConversationStep } from '../test-utils/seed-conversation-step';
import { seedTask } from '../test-utils/seed-task';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { writeTestTaskMessage } from '../test-utils/write-test-task-message';
import type { FaultPointID, TasksTables } from '../types';
import { StepAlreadyCommittedError } from './step-already-committed-error';
import { writeStepCommit } from './write-step-commit';

async function setupTest() {
  const tasks = await startTestTasks();

  const db = tasks.writer.db.$extendTables<
    TasksTables & Readonly<{ records: { readonly step_key: string | null } }>
  >();

  return {
    ...tasks,
    db,
    startTask: async (disposable: boolean) => {
      const starter = await seedConversationStep(tasks.context);

      const taskID = await seedTask(tasks.context, {
        starter: starter.claim,
        name: 'Tide tables',
        brief: 'Find the high tides for Saturday.',
        disposable,
      });

      const claim = await claimTask(tasks.context, {
        holder: 'runner-a',
        leaseMs: 60_000,
        taskID,
      });

      invariant(claim, 'the started task is ready to claim');

      const inbox = await readInbox(tasks.context, taskID);

      return { taskID, claim, brief: inbox.map((record) => record.sequence) };
    },
    readState: async (taskID: string) => {
      const task = await db
        .selectFrom('tasks')
        .select('state')
        .where('task_id', '=', taskID)
        .executeTakeFirstOrThrow();

      return task.state;
    },
    readKinds: async (
      kind: 'task.closed' | 'task_message' | 'task.run_ended' | 'task.message_refused',
    ) => {
      const entries = await readRecords(tasks.context.log, { afterSequence: 0, kinds: [kind] });

      return entries.map((entry) => entry.record);
    },
  };
}

test('it moves a task that waits with nothing unread to waiting', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  await writeStepCommit(ctx.context, claim, { next: 'wait', records: [], acknowledged: [] });

  const task = await ctx.db.selectFrom('tasks').selectAll().executeTakeFirstOrThrow();

  expect(task).toMatchObject({
    state: 'waiting',
    committed_steps: 1,
    started_step_key: null,
  });
});

test('it moves a task with more to do back to ready', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  await writeStepCommit(ctx.context, claim, { next: 'continue', records: [], acknowledged: [] });

  const task = await ctx.db.selectFrom('tasks').select('state').executeTakeFirstOrThrow();

  expect(task.state).toBe('ready');
});

test('it moves a finished task to done', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  await writeStepCommit(ctx.context, claim, { next: 'done', records: [], acknowledged: [] });

  const task = await ctx.db.selectFrom('tasks').select('state').executeTakeFirstOrThrow();

  expect(task.state).toBe('done');
});

test('it keeps a task ready when input it did not read is still in its inbox', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  const [message] = await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: claim.lease.workID,
      contentSource: 'owner',
      erasable: { text: 'one more thing' },
    },
  ]);

  invariant(message);

  await writeStepCommit(ctx.context, claim, { next: 'wait', records: [], acknowledged: [] });

  const task = await ctx.db.selectFrom('tasks').selectAll().executeTakeFirstOrThrow();

  expect(task).toMatchObject({
    state: 'ready',
    read_cursor: 0,
    last_inbox_sequence: message.sequence,
  });
});

test('it moves a task that holds its inbox to waiting with its input still unread', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  const [message] = await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: claim.lease.workID,
      contentSource: 'owner',
      erasable: { text: 'one more thing' },
    },
  ]);

  invariant(message);

  await writeStepCommit(ctx.context, claim, { next: 'hold', records: [], acknowledged: [] });

  const task = await ctx.db.selectFrom('tasks').selectAll().executeTakeFirstOrThrow();

  expect(task).toMatchObject({
    state: 'waiting',
    read_cursor: 0,
    last_inbox_sequence: message.sequence,
  });
});

test('it moves the read cursor over the contiguous run of acknowledged inbox records', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  const [first, , third] = await writeInboxRecords(
    ctx.context,
    ['first', 'second', 'third'].map((text) => ({
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: claim.lease.workID,
      erasable: { text },
    })),
  );

  invariant(first && third);

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [first.sequence, third.sequence],
  });

  const task = await ctx.db.selectFrom('tasks').selectAll().executeTakeFirstOrThrow();

  expect(task).toMatchObject({ state: 'ready', read_cursor: first.sequence });
});

test('it writes the step records and the commit record with its step key', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [
      {
        kind: 'turn_finished',
        definitions: { snapshotHash: 'sha256:test' },
        payload: { turns: 1 },
      },
    ],
    acknowledged: [],
  });

  const records = await readRecords(ctx.context.log, { afterSequence: 2 });

  expect(
    records.map((read) => [read.record.kind, read.record.thread, read.record.stepKey]),
  ).toStrictEqual([
    ['turn_finished', claim.lease.workID, null],
    ['task.step_committed', claim.lease.workID, `${claim.lease.workID}:1`],
  ]);
});

test('it commits the result that the step resolves in the commit in place of its own', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [
      {
        kind: 'turn_finished',
        definitions: { snapshotHash: 'sha256:test' },
        payload: { turns: 1 },
      },
    ],
    acknowledged: [],
    resolveInCommit: () =>
      Promise.resolve({
        next: 'done',
        records: [
          {
            kind: 'turn_finished',
            definitions: { snapshotHash: 'sha256:test' },
            payload: { turns: 2 },
          },
        ],
        acknowledged: [],
      }),
  });

  const records = await readRecords(ctx.context.log, { afterSequence: 2 });

  expect({
    state: await ctx.readState(claim.lease.workID),
    records: records.map((read) => [read.record.kind, read.record.payload]),
  }).toStrictEqual({
    state: 'done',
    records: [
      ['turn_finished', { turns: 2 }],
      ['task.step_committed', expect.objectContaining({ nextState: 'done' })],
    ],
  });
});

test('it keeps the step result when the step resolves nothing in the commit', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  await writeStepCommit(ctx.context, claim, {
    next: 'continue',
    records: [],
    acknowledged: [],
    resolveInCommit: () => Promise.resolve(null),
  });

  const state = await ctx.readState(claim.lease.workID);

  expect(state).toBe('ready');
});

test('it keeps the session boundary the step returned', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    sessionBoundary: 'entry-42',
  });

  const task = await ctx.db
    .selectFrom('tasks')
    .select('session_boundary')
    .executeTakeFirstOrThrow();

  expect(task.session_boundary).toBe('entry-42');
});

test('it sets each timer the step asked for', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  await writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    timers: [{ dueAt: 2_000_000 }],
  });

  const timers = await ctx.db.selectFrom('timers').selectAll().execute();

  expect(timers).toStrictEqual([
    {
      timer_id: expect.toBeString(),
      task_id: claim.lease.workID,
      due_at: 2_000_000,
      set_sequence: 3,
      fired_at: null,
      fired_sequence: null,
      withdrawn_sequence: null,
    },
  ]);
});

test('it frees the lease once the step commits', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  await writeStepCommit(ctx.context, claim, { next: 'wait', records: [], acknowledged: [] });

  const lease = await ctx.db.selectFrom('leases').selectAll().executeTakeFirstOrThrow();

  expect(lease).toMatchObject({ holder: null, expires_at: null, generation: 1 });
});

test('it commits a step key once, and a second commit changes nothing', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  await writeStepCommit(ctx.context, claim, { next: 'continue', records: [], acknowledged: [] });

  const rerun = await claimTask(ctx.context, { holder: 'runner-b', leaseMs: 60_000 });

  invariant(rerun);

  const second = writeStepCommit(
    ctx.context,
    { ...rerun, stepKey: claim.stepKey },
    { next: 'done', records: [], acknowledged: [] },
  );

  await second.catch(() => {});

  const commits = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['task.step_committed'],
  });

  expect(second).rejects.toThrowWithMessage(
    StepAlreadyCommittedError,
    `step ${claim.stepKey} has already committed`,
  );

  expect(commits.map((read) => read.record.stepKey)).toStrictEqual([claim.stepKey]);
});

test('it commits nothing once the lease expired', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  ctx.clock.advance(60_000);

  const commit = writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
  });

  await commit.catch(() => {});

  const task = await ctx.db.selectFrom('tasks').select('state').executeTakeFirstOrThrow();

  expect(commit).rejects.toMatchObject({ name: 'LeaseLostError' });
  expect(task.state).toBe('running');
});

test('it commits nothing once another runner claimed the task', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  ctx.clock.advance(60_000);

  await claimTask(ctx.context, { holder: 'runner-b', leaseMs: 60_000 });

  const commit = writeStepCommit(ctx.context, claim, {
    next: 'done',
    records: [],
    acknowledged: [],
  });

  await commit.catch(() => {});

  const task = await ctx.db.selectFrom('tasks').select('committed_steps').executeTakeFirstOrThrow();

  expect(commit).rejects.toMatchObject({ name: 'LeaseLostError' });
  expect(task.committed_steps).toBe(0);
});

test('it refuses a step record that carries a step key', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  const commit = writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [
      { kind: 'turn_finished', definitions: { snapshotHash: 'sha256:test' }, stepKey: 'x:1' },
    ],
    acknowledged: [],
  });

  await commit.catch(() => {});

  expect(commit).rejects.toThrowWithMessage(
    Error,
    "a step's turn_finished record carries a step key; only its commit does",
  );
});

test('it refuses a timer that is due at no time', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  const commit = writeStepCommit(ctx.context, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    timers: [{ dueAt: Number.NaN }],
  });

  await commit.catch(() => {});

  const task = await ctx.db.selectFrom('tasks').select('committed_steps').executeTakeFirstOrThrow();

  expect(commit).rejects.toThrowWithMessage(
    Error,
    "a step's timer is due at NaN, which is no time",
  );

  expect(task.committed_steps).toBe(0);
});

test('it reaches step.commit.before and step.commit.after around the commit', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  const reached: FaultPointID[] = [];

  setFaultPointHandler((id) => {
    reached.push(id);
  });

  onTestFinished(() => {
    setFaultPointHandler(null);
  });

  await writeStepCommit(ctx.context, claim, { next: 'wait', records: [], acknowledged: [] });

  expect(reached).toStrictEqual(['step.commit.before', 'step.commit.after']);
});

test('it pauses a task whose pause waited on the step, to resume where the step left it', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  await writeTaskControl(ctx.context, { taskID: claim.lease.workID, control: 'pause' });
  await writeStepCommit(ctx.context, claim, { next: 'wait', records: [], acknowledged: [] });

  const task = await ctx.db
    .selectFrom('tasks')
    .select(['state', 'pause_requested', 'resume_state', 'committed_steps'])
    .executeTakeFirstOrThrow();

  expect(task).toStrictEqual({
    state: 'paused',
    pause_requested: 0,
    resume_state: 'waiting',
    committed_steps: 1,
  });
});

test('it lets a task whose pause waited on its last step finish as done', async () => {
  const ctx = await setupTest();
  const claim = await createTestClaim(ctx.context, 'tidy the inbox');

  await writeTaskControl(ctx.context, { taskID: claim.lease.workID, control: 'pause' });
  await writeStepCommit(ctx.context, claim, { next: 'done', records: [], acknowledged: [] });

  const task = await ctx.db.selectFrom('tasks').select('state').executeTakeFirstOrThrow();

  expect(task.state).toBe('done');
});

test('it closes a disposable task whose task run ends reported, and still sends its report', async () => {
  const ctx = await setupTest();
  const task = await ctx.startTask(true);

  await writeStepCommit(ctx.context, task.claim, {
    next: 'done',
    records: [],
    acknowledged: task.brief,
    run: { activity: 'worked', report: { summary: 'High tide is at 06:42.' } },
  });

  const closed = await ctx.readKinds('task.closed');
  const ended = await ctx.readKinds('task.run_ended');
  const messages = await ctx.readKinds('task_message');
  const currentState = await ctx.readState(task.taskID);

  expect(currentState).toBe('closed');

  expect(closed.map((record) => record.payload)).toStrictEqual([
    {
      taskID: task.taskID,
      stepKey: task.claim.stepKey,
      timerIDs: [],
      closedBy: 'disposable',
    },
  ]);

  expect(ended.map((record) => record.payload['cause'])).toStrictEqual(['reported']);
  expect(messages.map((record) => record.payload['kind'])).toStrictEqual(['request', 'report']);
});

test('it keeps the task run open past a report while the turn goes on, and ends it reported and closes a disposable task at the step that ends the turn', async () => {
  const ctx = await setupTest();
  const task = await ctx.startTask(true);

  await writeStepCommit(ctx.context, task.claim, {
    next: 'continue',
    isTurnOpen: true,
    records: [],
    acknowledged: task.brief,
    run: { activity: 'worked', report: { summary: 'High tide is at 06:42.' } },
  });

  const endedMidTurn = await ctx.readKinds('task.run_ended');

  const next = await claimTask(ctx.context, {
    holder: 'runner-a',
    leaseMs: 60_000,
    taskID: task.taskID,
  });

  invariant(next, 'the task is ready for the turn to go on');

  await writeStepCommit(ctx.context, next, {
    next: 'wait',
    records: [],
    acknowledged: [],
    run: { activity: 'worked' },
  });

  const ended = await ctx.readKinds('task.run_ended');
  const messages = await ctx.readKinds('task_message');
  const currentState = await ctx.readState(task.taskID);

  expect({
    endedMidTurn,
    ended: ended.map((record) => [record.payload['cause'], record.payload['endedBy']]),
    messages: messages.map((record) => record.payload['kind']),
    currentState,
  }).toStrictEqual({
    endedMidTurn: [],
    ended: [['reported', `step:${next.stepKey}`]],
    messages: ['request', 'report'],
    currentState: 'closed',
  });
});

test.each([
  { name: 'a later step', turn: {} },
  { name: 'the step whose turn goes on', turn: { isTurnOpen: true as const } },
])(
  'it ends a task run reported and leaves the task waiting when $name reaches a limit after a report while the turn goes on',
  async (row) => {
    const ctx = await setupTest();
    const task = await ctx.startTask(false);

    await writeStepCommit(ctx.context, task.claim, {
      next: 'continue',
      isTurnOpen: true,
      records: [],
      acknowledged: task.brief,
      run: { activity: 'worked', report: { summary: 'Low tide is at 12:55.' } },
    });

    const next = await claimTask(ctx.context, {
      holder: 'runner-a',
      leaseMs: 60_000,
      taskID: task.taskID,
    });

    invariant(next, 'the task is ready for the turn to go on');

    await writeStepCommit(ctx.context, next, {
      next: 'continue',
      ...row.turn,
      records: [],
      acknowledged: [],
      run: { activity: 'none', limit: { meter: 'dollars', used: 5, limit: 5 } },
    });

    const ended = await ctx.readKinds('task.run_ended');
    const currentState = await ctx.readState(task.taskID);

    expect({
      ended: ended.map((record) => record.payload['cause']),
      currentState,
    }).toStrictEqual({ ended: ['reported'], currentState: 'waiting' });
  },
);

test.each([
  { name: 'in the task inbox', thread: 'task' },
  { name: 'on the conversation thread', thread: 'conversation' },
])(
  'it leaves a task that reaches a limit after a report unclaimable when a wait settles $name during that step',
  async (row) => {
    const ctx = await setupTest();
    const task = await ctx.startTask(false);

    await writeStepCommit(ctx.context, task.claim, {
      next: 'continue',
      isTurnOpen: true,
      records: [],
      acknowledged: task.brief,
      waits: [{ proposalID: 'proposal-a' }],
      run: { activity: 'worked', report: { summary: 'Low tide is at 12:55.' } },
    });

    const next = await claimTask(ctx.context, {
      holder: 'runner-a',
      leaseMs: 60_000,
      taskID: task.taskID,
    });

    invariant(next, 'the task is ready for the turn to go on');

    await withWriteTransaction(ctx.writer, (tx) =>
      writeThreadRecordInTransaction(tx, ctx.context, {
        kind: 'proposals.settled',
        definitions: ctx.context.definitions(),
        thread: row.thread === 'task' ? task.taskID : 'conversation',
        payload: {
          proposalID: 'proposal-a',
          shortID: 'proposal-a',
          family: 'skill',
          outcome: 'approved',
          answeredBy: null,
          usedBy: null,
          detail: null,
          task: null,
          replaced: null,
          byProposer: false,
        },
      }),
    );

    await writeStepCommit(ctx.context, next, {
      next: 'continue',
      isTurnOpen: true,
      records: [],
      acknowledged: [],
      run: { activity: 'worked', limit: { meter: 'dollars', used: 5, limit: 5 } },
    });

    const claimed = await claimTask(ctx.context, {
      holder: 'runner-a',
      leaseMs: 60_000,
      taskID: task.taskID,
    });

    const ended = await ctx.readKinds('task.run_ended');
    const currentState = await ctx.readState(task.taskID);

    expect({
      claimed,
      ended: ended.map((record) => record.payload['cause']),
      currentState,
    }).toStrictEqual({ claimed: null, ended: ['reported'], currentState: 'waiting' });
  },
);

test('it leaves a message that lands during a limit step after a report unread, with the task waiting for the next wake', async () => {
  const ctx = await setupTest();
  const task = await ctx.startTask(false);

  await writeStepCommit(ctx.context, task.claim, {
    next: 'continue',
    isTurnOpen: true,
    records: [],
    acknowledged: task.brief,
    run: { activity: 'worked', report: { summary: 'Low tide is at 12:55.' } },
  });

  const next = await claimTask(ctx.context, {
    holder: 'runner-a',
    leaseMs: 60_000,
    taskID: task.taskID,
  });

  invariant(next, 'the task is ready for the turn to go on');

  const [message] = await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: task.taskID,
      contentSource: 'owner',
      erasable: { text: 'Check the tide for Sunday too.' },
    },
  ]);

  invariant(message);

  await writeStepCommit(ctx.context, next, {
    next: 'continue',
    isTurnOpen: true,
    records: [],
    acknowledged: [],
    run: { activity: 'worked', limit: { meter: 'dollars', used: 5, limit: 5 } },
  });

  const currentState = await ctx.readState(task.taskID);
  const inbox = await readInbox(ctx.context, task.taskID);

  expect({
    currentState,
    unread: inbox.map((record) => record.sequence),
  }).toStrictEqual({ currentState: 'waiting', unread: [message.sequence] });
});

test('it marks the report message as outside content when the step reports outside content', async () => {
  const ctx = await setupTest();
  const task = await ctx.startTask(false);

  await writeStepCommit(ctx.context, task.claim, {
    next: 'done',
    isFinal: true,
    records: [],
    acknowledged: task.brief,
    run: { activity: 'worked', report: { summary: 'High tide is at 06:42.', outside: true } },
  });

  const messages = await ctx.readKinds('task_message');

  const report = messages.find((record) => record.payload['kind'] === 'report');

  expect(report?.payload['outside']).toBe(true);
});

test('it closes a disposable task whose first step did no work', async () => {
  const ctx = await setupTest();
  const task = await ctx.startTask(true);

  await writeStepCommit(ctx.context, task.claim, {
    next: 'wait',
    records: [],
    acknowledged: task.brief,
    run: { activity: 'none' },
  });

  const ended = await ctx.readKinds('task.run_ended');
  const currentState = await ctx.readState(task.taskID);

  expect(currentState).toBe('closed');
  expect(ended.map((record) => record.payload['cause'])).toStrictEqual(['no_work']);
});

test('it keeps a kept task open after its task run ends reported', async () => {
  const ctx = await setupTest();
  const task = await ctx.startTask(false);

  await writeStepCommit(ctx.context, task.claim, {
    next: 'done',
    records: [],
    acknowledged: task.brief,
    run: { activity: 'worked', report: { summary: 'High tide is at 06:42.' } },
  });

  const closed = await ctx.readKinds('task.closed');
  const currentState = await ctx.readState(task.taskID);

  expect(currentState).toBe('waiting');
  expect(closed).toStrictEqual([]);
});

test('it keeps a disposable task open when the task run ends at a limit', async () => {
  const ctx = await setupTest();
  const task = await ctx.startTask(true);

  await writeStepCommit(ctx.context, task.claim, {
    next: 'wait',
    records: [],
    acknowledged: task.brief,
    run: { activity: 'worked', limit: { meter: 'turns', used: 25, limit: 25 } },
  });

  const closed = await ctx.readKinds('task.closed');
  const currentState = await ctx.readState(task.taskID);

  expect(currentState).toBe('paused');
  expect(closed).toStrictEqual([]);
});

test('it leaves a kept task done after a reported final step', async () => {
  const ctx = await setupTest();
  const task = await ctx.startTask(false);

  await writeStepCommit(ctx.context, task.claim, {
    next: 'done',
    isFinal: true,
    records: [],
    acknowledged: task.brief,
    run: { activity: 'worked', report: { summary: 'High tide is at 06:42.' } },
  });

  const currentState = await ctx.readState(task.taskID);

  expect(currentState).toBe('done');
});

test('it writes the messages of a step result from the stepping task, one hop past the step', async () => {
  const ctx = await setupTest();
  const task = await ctx.startTask(false);

  await writeStepCommit(ctx.context, task.claim, {
    next: 'wait',
    records: [],
    acknowledged: task.brief,
    messages: [
      {
        to: 'conversation',
        kind: 'progress',
        body: 'The session opened a pull request.',
        replyTo: null,
        onBehalfOf: [],
        wake: true,
      },
    ],
  });

  const sent = await ctx.readKinds('task_message');

  expect(
    sent
      .filter((record) => record.payload['from'] === task.taskID)
      .map((record) => ({ thread: record.thread, payload: record.payload })),
  ).toStrictEqual([
    {
      thread: 'conversation',
      payload: {
        messageID: expect.toBeString(),
        from: task.taskID,
        to: 'conversation',
        kind: 'progress',
        replyTo: null,
        onBehalfOf: [],
        hop: 1,
        hopLimit: 6,
        wake: true,
        woke: true,
        opensWait: false,
        source: `task:${task.taskID}`,
      },
    },
  ]);
});

test('it records a step message that the message write refuses, on the stepping task', async () => {
  const ctx = await setupTest();
  const task = await ctx.startTask(false);

  await writeStepCommit(ctx.context, task.claim, {
    next: 'wait',
    records: [],
    acknowledged: task.brief,
    messages: [
      {
        to: 'no-such-task',
        kind: 'progress',
        body: 'The session opened a pull request.',
        replyTo: null,
        onBehalfOf: [],
        wake: true,
      },
    ],
  });

  const refused = await ctx.readKinds('task.message_refused');

  expect(
    refused.map((record) => ({ thread: record.thread, payload: record.payload })),
  ).toStrictEqual([
    {
      thread: task.taskID,
      payload: {
        from: task.taskID,
        to: 'no-such-task',
        kind: 'progress',
        stepKey: task.claim.stepKey,
        refusal: { reason: 'unknown_task', taskID: 'no-such-task' },
      },
    },
  ]);
});

test('it counts the hop of a step message from its sender hop when the step sets one', async () => {
  const ctx = await setupTest();
  const task = await ctx.startTask(false);

  await writeStepCommit(ctx.context, task.claim, {
    next: 'wait',
    records: [],
    acknowledged: task.brief,
    messages: [
      {
        to: 'conversation',
        kind: 'progress',
        body: 'The session opened a pull request.',
        replyTo: null,
        onBehalfOf: [],
        wake: true,
        senderHop: 3,
      },
    ],
  });

  const sent = await ctx.readKinds('task_message');

  const message = sent.find((record) => record.payload['from'] === task.taskID);

  expect(message?.payload['hop']).toBe(4);
});

test('it keeps a disposable task open when input arrived that it did not read', async () => {
  const ctx = await setupTest();
  const task = await ctx.startTask(true);

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: task.taskID,
      contentSource: 'owner',
      erasable: { text: 'one more thing' },
    },
  ]);

  await writeStepCommit(ctx.context, task.claim, {
    next: 'done',
    records: [],
    acknowledged: task.brief,
    run: { activity: 'worked', report: { summary: 'High tide is at 06:42.' } },
  });

  const closed = await ctx.readKinds('task.closed');
  const currentState = await ctx.readState(task.taskID);

  expect(currentState).toBe('ready');
  expect(closed).toStrictEqual([]);
});

test('it keeps a disposable task open when a message that did not wake it is unread', async () => {
  const ctx = await setupTest();
  const task = await ctx.startTask(true);

  await writeInboxRecords(ctx.context, [
    {
      kind: 'task_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: task.taskID,
      payload: {
        messageID: 'p7rw2c9tln',
        from: 'conversation',
        to: task.taskID,
        kind: 'chat',
        replyTo: null,
        onBehalfOf: [],
        hop: 1,
        hopLimit: 20,
        wake: true,
        woke: false,
        source: 'task:conversation',
      },
      erasable: { body: 'read this on your next run' },
    },
  ]);

  await writeStepCommit(ctx.context, task.claim, {
    next: 'done',
    records: [],
    acknowledged: task.brief,
    run: { activity: 'worked', report: { summary: 'High tide is at 06:42.' } },
  });

  const closed = await ctx.readKinds('task.closed');
  const currentState = await ctx.readState(task.taskID);

  expect(currentState).toBe('waiting');
  expect(closed).toStrictEqual([]);
});

test('it keeps a disposable task open while it waits on a reply', async () => {
  const ctx = await setupTest();
  const task = await ctx.startTask(true);

  await writeTestTaskMessage(ctx.context, buildStartedDirectory(task.taskID), {
    from: task.taskID,
    to: 'conversation',
    kind: 'question',
    body: 'Which harbour?',
    replyTo: null,
    onBehalfOf: [],
    wake: true,
  });

  await writeStepCommit(ctx.context, task.claim, {
    next: 'done',
    records: [],
    acknowledged: task.brief,
    run: { activity: 'worked', report: { summary: 'Asked which harbour.' } },
  });

  const closed = await ctx.readKinds('task.closed');
  const currentState = await ctx.readState(task.taskID);

  expect(currentState).toBe('waiting');
  expect(closed).toStrictEqual([]);
});

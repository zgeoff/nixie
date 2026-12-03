import { expect, onTestFinished, test } from 'bun:test';
import { runOracle, startE2ENixie } from '@heynixie/server/test-utils';
import { waitForCondition } from '@heynixie/testing';

async function setupTest() {
  const nixie = await startE2ENixie();

  return { nixie };
}

// A stop keeps the task's sandbox, because a restart of the task carries on in the same session.
// Only a close destroys it.
test.each([
  {
    control: 'pause',
    priorControls: [],
    from: 'waiting',
    kind: 'task.paused',
    to: 'paused',
    isSandboxDestroyed: false,
  },
  {
    control: 'stop',
    priorControls: [],
    from: 'waiting',
    kind: 'task.stopped',
    to: 'stopped',
    isSandboxDestroyed: false,
  },
  {
    control: 'stop',
    priorControls: ['pause'],
    from: 'paused',
    kind: 'task.stopped',
    to: 'stopped',
    isSandboxDestroyed: false,
  },
  {
    control: 'restart',
    priorControls: ['stop'],
    from: 'stopped',
    kind: 'task.restarted',
    to: 'waiting',
    isSandboxDestroyed: false,
  },
  {
    control: 'close',
    priorControls: [],
    from: 'waiting',
    kind: 'task.closed',
    to: 'closed',
    isSandboxDestroyed: true,
  },
] as const)(
  'it leaves a $from task as it was when nixie dies before a $control commits, and applies the $control once on the retry',
  async (row) => {
    const ctx = await setupTest();

    const first = ctx.nixie.harness.start();

    await first.ready;

    await ctx.nixie.waitForQueueCheck();

    ctx.nixie.model.addReplies(
      {
        toolUse: {
          name: 'mcp__nixie__task_start',
          input: { name: 'Tide tables', brief: 'Find the high tides at Bramble Quay on Saturday.' },
        },
      },
      { text: 'Noted.' },
      { text: 'Noted.' },
    );

    void first.request('sendMessage', { thread: 'conversation', text: 'When is high tide?' });

    const created = await ctx.nixie.waitForRecord(
      (record) => record.kind === 'task.created' && record.payload['startedBy'] === 'conversation',
    );

    const taskID = String(created.payload['taskID']);

    await ctx.nixie.waitForRecord((record) => record.stepKey === `${taskID}:1`);

    for (const prior of row.priorControls) {
      await first.request('controlTask', { taskID, control: prior });
    }

    await first.request('arm', { point: 'control.commit.before', kind: 'task', workID: taskID });

    void first.request('controlTask', { taskID, control: row.control });

    await first.waitForArrival('control.commit.before', taskID);
    await first.kill();

    const second = ctx.nixie.harness.start();

    await second.ready;

    const tasksAfterRestart = await ctx.nixie.readTasks();
    const recordsAfterRestart = await ctx.nixie.readRecords();

    await second.request('controlTask', { taskID, control: row.control });
    await second.kill();

    const third = ctx.nixie.harness.start();

    await third.ready;

    await third.kill();

    const records = await ctx.nixie.readRecords();
    const tasks = await ctx.nixie.readTasks();
    const oracle = await runOracle(ctx.nixie);

    const sandboxes = records
      .filter((record) => record.kind === 'sandbox.created')
      .filter((record) => JSON.stringify(record.payload).includes(`"owner":"${taskID}"`))
      .map((record) => record.payload['sandboxID']);

    const destroyed = records
      .filter((record) => record.kind === 'sandbox.destroyed')
      .map((record) => record.payload['sandboxID']);

    expect(tasksAfterRestart).toPartiallyContain({ id: taskID, state: row.from });
    expect(recordsAfterRestart.filter((record) => record.kind === row.kind)).toStrictEqual([]);
    expect(tasks).toPartiallyContain({ id: taskID, state: row.to });
    expect(records.filter((record) => record.kind === row.kind)).toHaveLength(1);
    expect(sandboxes).toHaveLength(1);
    expect(destroyed.includes(sandboxes[0])).toBe(row.isSandboxDestroyed);

    expect(oracle).toStrictEqual({
      repeatedStepKeys: [],
      repeatedActions: [],
      strayCalls: [],
      strayReplies: [],
      heldLeases: [],
      unreadyTasks: [],
      changedEndStates: [],
      projectionDrift: [],
    });
  },
);

// A stop and a close free the step's lease first, so commits cannot show the abort. It shows in
// the model call that the control hangs up while the reply is held back. A pause lets the call
// finish.
test.each([
  {
    control: 'pause',
    kind: 'task.pause_requested',
    settledKind: 'task.paused',
    to: 'paused',
    stepCommits: 1,
    abortedCalls: 0,
    isSandboxDestroyed: false,
  },
  {
    control: 'stop',
    kind: 'task.stopped',
    settledKind: 'task.stopped',
    to: 'stopped',
    stepCommits: 0,
    abortedCalls: 1,
    isSandboxDestroyed: false,
  },
  {
    control: 'close',
    kind: 'task.closed',
    settledKind: 'sandbox.destroyed',
    to: 'closed',
    stepCommits: 0,
    abortedCalls: 1,
    isSandboxDestroyed: true,
  },
] as const)(
  'it leaves a running task alone when nixie dies before a $control commits, and applies the $control once on the retry',
  async (row) => {
    const ctx = await setupTest();

    const first = ctx.nixie.harness.start();

    await first.ready;

    await ctx.nixie.waitForQueueCheck();

    ctx.nixie.model.addReplies(
      {
        toolUse: {
          name: 'mcp__nixie__task_start',
          input: { name: 'Tide tables', brief: 'Find the high tides at Bramble Quay on Saturday.' },
        },
      },
      { text: 'Noted.' },
      { text: 'Noted.' },
    );

    void first.request('sendMessage', { thread: 'conversation', text: 'When is high tide?' });

    const created = await ctx.nixie.waitForRecord(
      (record) => record.kind === 'task.created' && record.payload['startedBy'] === 'conversation',
    );

    const taskID = String(created.payload['taskID']);

    await ctx.nixie.waitForRecord((record) => record.stepKey === `${taskID}:1`);

    const heldFirst = Promise.withResolvers<void>();
    const heldSecond = Promise.withResolvers<void>();

    onTestFinished(() => {
      heldFirst.resolve();
      heldSecond.resolve();
    });

    const callsBefore = ctx.nixie.model.requests.length;

    ctx.nixie.model.addReplies({ text: 'The morning tide is at 06:42.', gate: heldFirst.promise });
    void first.request('sendMessage', { thread: taskID, text: 'Only the morning tide.' });

    await ctx.nixie.waitForModelCalls(callsBefore + 1);
    await first.request('arm', { point: 'control.commit.before', kind: 'task', workID: taskID });

    void first.request('controlTask', { taskID, control: row.control });

    await first.waitForArrival('control.commit.before', taskID);
    await first.kill();

    await waitForCondition(() => ctx.nixie.model.abandonedRequests.length > 0);

    const abandonedBefore = ctx.nixie.model.abandonedRequests.length;

    ctx.nixie.model.addReplies({ text: 'The morning tide is at 06:42.', gate: heldSecond.promise });

    const second = ctx.nixie.harness.start();

    await second.ready;

    await ctx.nixie.waitForModelCalls(callsBefore + 2);

    const tasksAfterRestart = await ctx.nixie.readTasks();
    const recordsAfterRestart = await ctx.nixie.readRecords();

    await second.request('controlTask', { taskID, control: row.control });

    if (row.abortedCalls > 0) {
      await waitForCondition(
        () => ctx.nixie.model.abandonedRequests.length >= abandonedBefore + row.abortedCalls,
      );
    }

    heldSecond.resolve();

    await ctx.nixie.waitForRecord((record) => record.kind === row.settledKind);
    await second.kill();

    const records = await ctx.nixie.readRecords();
    const tasks = await ctx.nixie.readTasks();
    const oracle = await runOracle(ctx.nixie);

    const sandboxes = records
      .filter((record) => record.kind === 'sandbox.created')
      .filter((record) => JSON.stringify(record.payload).includes(`"owner":"${taskID}"`))
      .map((record) => record.payload['sandboxID']);

    const destroyed = records
      .filter((record) => record.kind === 'sandbox.destroyed')
      .map((record) => record.payload['sandboxID']);

    const commitsBefore = recordsAfterRestart.filter(
      (record) => record.kind === 'task.step_committed' && record.thread === taskID,
    );

    const commits = records.filter(
      (record) => record.kind === 'task.step_committed' && record.thread === taskID,
    );

    expect(tasksAfterRestart).toPartiallyContain({ id: taskID, state: 'running' });
    expect(recordsAfterRestart.filter((record) => record.kind === row.kind)).toStrictEqual([]);
    expect(tasks).toPartiallyContain({ id: taskID, state: row.to });
    expect(records.filter((record) => record.kind === row.kind)).toHaveLength(1);
    expect(commits).toHaveLength(commitsBefore.length + row.stepCommits);
    expect(ctx.nixie.model.abandonedRequests).toHaveLength(abandonedBefore + row.abortedCalls);
    expect(sandboxes).toHaveLength(1);
    expect(destroyed.includes(sandboxes[0])).toBe(row.isSandboxDestroyed);

    expect(oracle).toStrictEqual({
      repeatedStepKeys: [],
      repeatedActions: [],
      strayCalls: [],
      strayReplies: [],
      heldLeases: [],
      unreadyTasks: [],
      changedEndStates: [],
      projectionDrift: [],
    });
  },
);

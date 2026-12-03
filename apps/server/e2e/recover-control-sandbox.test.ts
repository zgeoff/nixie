import { expect, test } from 'bun:test';
import { runOracle, startE2ENixie } from '@heynixie/server/test-utils';

async function setupTest() {
  const nixie = await startE2ENixie();

  return { nixie };
}

test.each([
  { control: 'pause', kind: 'task.paused', state: 'paused', keepsSandbox: true },
  { control: 'stop', kind: 'task.stopped', state: 'stopped', keepsSandbox: true },
  { control: 'close', kind: 'task.closed', state: 'closed', keepsSandbox: false },
] as const)(
  'it leaves a waiting task as it was when nixie dies before a $control commits, and applies the $control once on the retry',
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

    expect(tasksAfterRestart).toPartiallyContain({ id: taskID, state: 'waiting' });
    expect(recordsAfterRestart.filter((record) => record.kind === row.kind)).toStrictEqual([]);
    expect(tasks).toPartiallyContain({ id: taskID, state: row.state });
    expect(records.filter((record) => record.kind === row.kind)).toHaveLength(1);
    expect(sandboxes).toHaveLength(1);
    expect(destroyed.includes(sandboxes[0])).toBe(!row.keepsSandbox);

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

test('it leaves a stopped task stopped when nixie dies before a restart commits, and restarts it once on the retry with its sandbox kept', async () => {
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
  await first.request('controlTask', { taskID, control: 'stop' });
  await first.request('arm', { point: 'control.commit.before', kind: 'task', workID: taskID });

  void first.request('controlTask', { taskID, control: 'restart' });

  await first.waitForArrival('control.commit.before', taskID);
  await first.kill();

  const second = ctx.nixie.harness.start();

  await second.ready;

  const tasksAfterRestart = await ctx.nixie.readTasks();
  const recordsAfterRestart = await ctx.nixie.readRecords();

  await second.request('controlTask', { taskID, control: 'restart' });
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

  expect(tasksAfterRestart).toPartiallyContain({ id: taskID, state: 'stopped' });

  expect(recordsAfterRestart.filter((record) => record.kind === 'task.restarted')).toStrictEqual(
    [],
  );

  expect(tasks).toPartiallyContain({ id: taskID, state: 'waiting' });
  expect(records.filter((record) => record.kind === 'task.restarted')).toHaveLength(1);
  expect(sandboxes).toHaveLength(1);
  expect(destroyed).not.toContain(sandboxes[0]);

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
});

test('it leaves a paused task paused when nixie dies before a stop commits, and stops it once on the retry', async () => {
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
  await first.request('controlTask', { taskID, control: 'pause' });
  await first.request('arm', { point: 'control.commit.before', kind: 'task', workID: taskID });

  void first.request('controlTask', { taskID, control: 'stop' });

  await first.waitForArrival('control.commit.before', taskID);
  await first.kill();

  const second = ctx.nixie.harness.start();

  await second.ready;

  const tasksAfterRestart = await ctx.nixie.readTasks();
  const recordsAfterRestart = await ctx.nixie.readRecords();

  await second.request('controlTask', { taskID, control: 'stop' });
  await second.kill();

  const records = await ctx.nixie.readRecords();
  const tasks = await ctx.nixie.readTasks();
  const oracle = await runOracle(ctx.nixie);

  expect(tasksAfterRestart).toPartiallyContain({ id: taskID, state: 'paused' });
  expect(recordsAfterRestart.filter((record) => record.kind === 'task.stopped')).toStrictEqual([]);
  expect(tasks).toPartiallyContain({ id: taskID, state: 'stopped' });
  expect(records.filter((record) => record.kind === 'task.stopped')).toHaveLength(1);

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
});

test('it leaves a running task without a pause request when nixie dies before a pause commits, and requests it once on the retry', async () => {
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

  const heldReply = Promise.withResolvers<void>();
  const callsBefore = ctx.nixie.model.requests.length;

  ctx.nixie.model.addReplies({ text: 'The morning tide is at 06:42.', gate: heldReply.promise });
  void first.request('sendMessage', { thread: taskID, text: 'Only the morning tide.' });

  await ctx.nixie.waitForModelCalls(callsBefore + 1);
  await first.request('arm', { point: 'control.commit.before', kind: 'task', workID: taskID });

  void first.request('controlTask', { taskID, control: 'pause' });

  await first.waitForArrival('control.commit.before', taskID);
  await first.kill();

  const second = ctx.nixie.harness.start();

  await second.ready;

  const tasksAfterRestart = await ctx.nixie.readTasks();
  const recordsAfterRestart = await ctx.nixie.readRecords();

  await second.request('controlTask', { taskID, control: 'pause' });
  await second.kill();

  const records = await ctx.nixie.readRecords();

  expect(tasksAfterRestart).toPartiallyContain({ id: taskID, state: 'running' });

  expect(
    recordsAfterRestart.filter((record) => record.kind === 'task.pause_requested'),
  ).toStrictEqual([]);

  expect(records.filter((record) => record.kind === 'task.pause_requested')).toHaveLength(1);
});

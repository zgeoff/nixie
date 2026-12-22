import { expect, onTestFinished, test } from 'bun:test';
import { runOracle, startE2ENixie } from '@heynixie/server/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { ignoreRejection } from '@zgeoff/std';
import { isConversationTurn } from '../src/test-utils/is-conversation-turn';

async function setupTest() {
  const nixie = await startE2ENixie();

  return { nixie };
}

// A task run that ends at a stop keeps its task open with its sandbox, so a restart carries on in
// the same session. Only a close destroys the sandbox. A stop or a close ends the task's open run,
// and the conversation reads the run's report in a turn of its own; a pause leaves the run open.
test.each([
  {
    control: 'pause',
    priorControls: [],
    from: 'waiting',
    kind: 'task.paused',
    to: 'paused',
    sandbox: 'keeps',
    reportTurns: 0,
    requests: 3,
  },
  {
    control: 'stop',
    priorControls: [],
    from: 'waiting',
    kind: 'task.stopped',
    to: 'stopped',
    sandbox: 'keeps',
    reportTurns: 1,
    requests: 4,
  },
  {
    control: 'stop',
    priorControls: ['pause'],
    from: 'paused',
    kind: 'task.stopped',
    to: 'stopped',
    sandbox: 'keeps',
    reportTurns: 1,
    requests: 4,
  },
  {
    control: 'restart',
    priorControls: ['stop'],
    from: 'stopped',
    kind: 'task.restarted',
    to: 'waiting',
    sandbox: 'keeps',
    reportTurns: 1,
    requests: 4,
  },
  {
    control: 'close',
    priorControls: [],
    from: 'waiting',
    kind: 'task.closed',
    to: 'closed',
    sandbox: 'destroys',
    reportTurns: 1,
    requests: 4,
  },
] as const)(
  'it leaves a $from task as it was when nixie dies before a $control commits, then applies the $control once and $sandbox the sandbox',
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
        when: isConversationTurn,
      },
      { text: 'Noted.', when: isConversationTurn },
      { text: 'Noted.', when: (body) => !isConversationTurn(body) },
      ...Array.from({ length: row.reportTurns }, () => ({
        text: 'Noted.',
        when: isConversationTurn,
      })),
    );

    ignoreRejection(
      first.request('sendMessage', { thread: 'conversation', text: 'When is high tide?' }),
      'a failed send never starts the turn that the test waits for',
    );

    const created = await ctx.nixie.waitForRecord(
      (record) => record.kind === 'task.created' && record.payload['startedBy'] === 'conversation',
    );

    const taskID = String(created.payload['taskID']);

    await ctx.nixie.waitForRecord(
      (record) => record.kind === 'task.step_committed' && record.stepKey === `${taskID}:1`,
    );

    for (const prior of row.priorControls) {
      await first.request('controlTask', { taskID, control: prior });
    }

    // each turn so far ends before the kill, so none sends its request again after the restart
    await ctx.nixie.harness.advance(0, { settle: true, settleTimeoutMs: 10_000 });
    await first.request('arm', { point: 'control.commit.before', kind: 'task', workID: taskID });

    ignoreRejection(
      first.request('controlTask', { taskID, control: row.control }),
      'the test kills nixie, which can end the request with no answer',
    );

    await first.waitForArrival('control.commit.before', taskID);
    await first.kill();

    const second = ctx.nixie.harness.start();

    await second.ready;

    const tasksAfterRestart = await ctx.nixie.readTasks();
    const recordsAfterRestart = await ctx.nixie.readRecords();

    await second.request('controlTask', { taskID, control: row.control });
    await ctx.nixie.harness.advance(1000, { settle: true, settleTimeoutMs: 10_000 });
    await second.kill();

    const third = ctx.nixie.harness.start();

    await third.ready;
    await waitForCondition(() => ctx.nixie.readSweptStates().length === 3);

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

    const requests = ctx.nixie.model.requests.filter((request) => request.path === '/v1/messages');

    expect(tasksAfterRestart).toPartiallyContain({ id: taskID, state: row.from });
    expect(recordsAfterRestart.filter((record) => record.kind === row.kind)).toStrictEqual([]);
    expect(tasks).toPartiallyContain({ id: taskID, state: row.to });
    expect(records.filter((record) => record.kind === row.kind)).toHaveLength(1);
    expect(sandboxes).toHaveLength(1);
    expect(destroyed.includes(sandboxes[0])).toBe(row.sandbox === 'destroys');

    expect({
      requests: requests.length,
      stepErrors: records.filter((record) => record.kind === 'task.step_errored'),
    }).toStrictEqual({ requests: row.requests, stepErrors: [] });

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

// A stop and a close free the step's lease, so the held step commits nothing once its reply comes,
// and a pause lets it commit. The user's close control closes a running task, unlike the
// `task.close` tool, which refuses one that still works.
test.each([
  {
    control: 'pause',
    kind: 'task.pause_requested',
    settledKind: 'task.paused',
    to: 'paused',
    stepCommits: 1,
    sandbox: 'keeps',
    reportTurns: 0,
    requests: 5,
  },
  {
    control: 'stop',
    kind: 'task.stopped',
    settledKind: 'task.stopped',
    to: 'stopped',
    stepCommits: 0,
    sandbox: 'keeps',
    reportTurns: 1,
    requests: 6,
  },
  {
    control: 'close',
    kind: 'task.closed',
    settledKind: 'sandbox.destroyed',
    to: 'closed',
    stepCommits: 0,
    sandbox: 'destroys',
    reportTurns: 1,
    requests: 6,
  },
] as const)(
  'it leaves a running task alone when nixie dies before a $control commits, then applies the $control once and $sandbox the sandbox',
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
        when: isConversationTurn,
      },
      { text: 'Noted.', when: isConversationTurn },
      { text: 'Noted.', when: (body) => !isConversationTurn(body) },
    );

    ignoreRejection(
      first.request('sendMessage', { thread: 'conversation', text: 'When is high tide?' }),
      'a failed send never starts the turn that the test waits for',
    );

    const created = await ctx.nixie.waitForRecord(
      (record) => record.kind === 'task.created' && record.payload['startedBy'] === 'conversation',
    );

    const taskID = String(created.payload['taskID']);

    await ctx.nixie.waitForRecord(
      (record) => record.kind === 'task.step_committed' && record.stepKey === `${taskID}:1`,
    );

    // each turn so far ends before the kill, so none sends its request again after the restart
    await ctx.nixie.harness.advance(0, { settle: true, settleTimeoutMs: 10_000 });

    const heldFirst = Promise.withResolvers<void>();
    const heldSecond = Promise.withResolvers<void>();

    onTestFinished(() => {
      heldFirst.resolve();
      heldSecond.resolve();
    });

    const callsBeforeMessage = ctx.nixie.model.requests.length;

    ctx.nixie.model.addReplies({
      text: 'The morning tide is at 06:42.',
      gate: heldFirst.promise,
      when: (body) => !isConversationTurn(body),
    });

    ignoreRejection(
      first.request('sendMessage', { thread: taskID, text: 'Only the morning tide.' }),
      'a failed send never starts the turn that the test waits for',
    );

    await waitForCondition(() =>
      ctx.nixie.model.requests
        .slice(callsBeforeMessage)
        .some((request) => request.body !== null && !isConversationTurn(request.body)),
    );

    await first.request('arm', { point: 'control.commit.before', kind: 'task', workID: taskID });

    ignoreRejection(
      first.request('controlTask', { taskID, control: row.control }),
      'the test kills nixie, which can end the request with no answer',
    );

    await first.waitForArrival('control.commit.before', taskID);
    await first.kill();

    heldFirst.resolve();

    const callsAtKill = ctx.nixie.model.requests.length;

    // the held reply answers only a task, so the control meets the restarted step in flight
    ctx.nixie.model.addReplies(
      {
        text: 'The morning tide is at 06:42.',
        gate: heldSecond.promise,
        when: (body) => !isConversationTurn(body),
      },
      ...Array.from({ length: row.reportTurns }, () => ({
        text: 'Noted.',
        when: isConversationTurn,
      })),
    );

    const second = ctx.nixie.harness.start();

    await second.ready;

    await waitForCondition(() =>
      ctx.nixie.model.requests
        .slice(callsAtKill)
        .some((request) => request.body !== null && !isConversationTurn(request.body)),
    );

    const tasksAfterRestart = await ctx.nixie.readTasks();
    const recordsAfterRestart = await ctx.nixie.readRecords();

    await second.request('controlTask', { taskID, control: row.control });

    heldSecond.resolve();

    await ctx.nixie.waitForRecord((record) => record.kind === row.settledKind);
    await ctx.nixie.harness.advance(1000, { settle: true, settleTimeoutMs: 10_000 });
    await second.kill();

    const third = ctx.nixie.harness.start();

    await third.ready;
    await waitForCondition(() => ctx.nixie.readSweptStates().length === 3);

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

    const commitsBefore = recordsAfterRestart.filter(
      (record) => record.kind === 'task.step_committed' && record.thread === taskID,
    );

    const commits = records.filter(
      (record) => record.kind === 'task.step_committed' && record.thread === taskID,
    );

    const requests = ctx.nixie.model.requests.filter((request) => request.path === '/v1/messages');

    expect(tasksAfterRestart).toPartiallyContain({ id: taskID, state: 'running' });
    expect(recordsAfterRestart.filter((record) => record.kind === row.kind)).toStrictEqual([]);
    expect(tasks).toPartiallyContain({ id: taskID, state: row.to });
    expect(records.filter((record) => record.kind === row.kind)).toHaveLength(1);
    expect(commits).toHaveLength(commitsBefore.length + row.stepCommits);
    expect(sandboxes).toHaveLength(1);
    expect(destroyed.includes(sandboxes[0])).toBe(row.sandbox === 'destroys');

    expect({
      requests: requests.length,
      stepErrors: records.filter((record) => record.kind === 'task.step_errored'),
    }).toStrictEqual({ requests: row.requests, stepErrors: [] });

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

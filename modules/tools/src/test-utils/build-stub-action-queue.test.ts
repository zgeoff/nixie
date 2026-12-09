import { expect, test } from 'bun:test';
import { buildStubActionQueue } from './build-stub-action-queue';

test('it gives each new action its own ID and holds the action under it', async () => {
  const stub = buildStubActionQueue();

  const first = await stub.enqueueAction({
    call: { callID: 'call-1', tool: 'test.send', input: { to: 'a' }, toolUseID: null },
    run: {
      runID: 'run-1',
      thread: 'task-1',
      logThread: 'task-1',
      tools: ['test.send'],
      model: { model: 'm', profile: 'p' },
    },
    decision: { outcome: 'allow', stage: 3, rule: null },
    callSequence: 1,
    actionHash: 'hash-1',
    deadlineAt: null,
    effects: ['send'],
  });

  const second = await stub.enqueueAction({
    call: { callID: 'call-2', tool: 'test.send', input: { to: 'b' }, toolUseID: null },
    run: {
      runID: 'run-1',
      thread: 'task-1',
      logThread: 'task-1',
      tools: ['test.send'],
      model: { model: 'm', profile: 'p' },
    },
    decision: { outcome: 'allow', stage: 3, rule: null },
    callSequence: 3,
    actionHash: 'hash-1',
    deadlineAt: null,
    effects: ['send'],
  });

  expect(first).not.toBe(second);

  expect(stub.actions.map((entry) => [entry.actionID, entry.action.callSequence])).toStrictEqual([
    [first, 1],
    [second, 3],
  ]);
});

test("it gives a repeat of an earlier action's tool and input that action's ID", async () => {
  const stub = buildStubActionQueue();

  const first = await stub.enqueueAction({
    call: { callID: 'call-1', tool: 'test.send', input: { to: 'a' }, toolUseID: null },
    run: {
      runID: 'run-1',
      thread: 'task-1',
      logThread: 'task-1',
      tools: ['test.send'],
      model: { model: 'm', profile: 'p' },
    },
    decision: { outcome: 'allow', stage: 3, rule: null },
    callSequence: 1,
    actionHash: 'hash-1',
    deadlineAt: null,
    effects: ['send'],
  });

  const repeat = await stub.enqueueAction({
    call: { callID: 'call-2', tool: 'test.send', input: { to: 'a' }, toolUseID: null },
    run: {
      runID: 'run-2',
      thread: 'task-1',
      logThread: 'task-1',
      tools: ['test.send'],
      model: { model: 'm', profile: 'p' },
    },
    decision: { outcome: 'allow', stage: 3, rule: null },
    callSequence: 5,
    actionHash: 'hash-1',
    deadlineAt: null,
    effects: ['send'],
  });

  expect(repeat).toBe(first);
  expect(stub.actions).toHaveLength(1);
});

test("it gives another task's call with the same tool and input its own ID", async () => {
  const stub = buildStubActionQueue();

  const first = await stub.enqueueAction({
    call: { callID: 'call-1', tool: 'test.send', input: { to: 'a' }, toolUseID: null },
    run: {
      runID: 'run-1',
      thread: 'task-1',
      logThread: 'task-1',
      tools: ['test.send'],
      model: { model: 'm', profile: 'p' },
    },
    decision: { outcome: 'allow', stage: 3, rule: null },
    callSequence: 1,
    actionHash: 'hash-1',
    deadlineAt: null,
    effects: ['send'],
  });

  const other = await stub.enqueueAction({
    call: { callID: 'call-2', tool: 'test.send', input: { to: 'a' }, toolUseID: null },
    run: {
      runID: 'run-2',
      thread: 'task-2',
      logThread: 'task-2',
      tools: ['test.send'],
      model: { model: 'm', profile: 'p' },
    },
    decision: { outcome: 'allow', stage: 3, rule: null },
    callSequence: 5,
    actionHash: 'hash-1',
    deadlineAt: null,
    effects: ['send'],
  });

  expect(other).not.toBe(first);
  expect(stub.actions).toHaveLength(2);
});

test('it answers a pending wait with the outcome written for its action', async () => {
  const stub = buildStubActionQueue();

  const actionID = await stub.enqueueAction({
    call: { callID: 'call-1', tool: 'test.send', input: { to: 'a' }, toolUseID: null },
    run: {
      runID: 'run-1',
      thread: 'task-1',
      logThread: 'task-1',
      tools: ['test.send'],
      model: { model: 'm', profile: 'p' },
    },
    decision: { outcome: 'allow', stage: 3, rule: null },
    callSequence: 1,
    actionHash: 'hash-1',
    deadlineAt: null,
    effects: ['send'],
  });

  const wait = stub.queue.waitForOutcome(actionID, 10_000);

  stub.writeOutcome(actionID, { outcome: 'done', result: { delivered: true } });

  expect(wait).resolves.toStrictEqual({ outcome: 'done', result: { delivered: true } });
});

test('it answers a wait that starts after the action settled with its outcome', async () => {
  const stub = buildStubActionQueue();

  const actionID = await stub.enqueueAction({
    call: { callID: 'call-1', tool: 'test.send', input: { to: 'a' }, toolUseID: null },
    run: {
      runID: 'run-1',
      thread: 'task-1',
      logThread: 'task-1',
      tools: ['test.send'],
      model: { model: 'm', profile: 'p' },
    },
    decision: { outcome: 'allow', stage: 3, rule: null },
    callSequence: 1,
    actionHash: 'hash-1',
    deadlineAt: null,
    effects: ['send'],
  });

  stub.writeOutcome(actionID, { outcome: 'failed', reason: 'the provider refused it' });

  const outcome = await stub.queue.waitForOutcome(actionID, 10_000);

  expect(outcome).toStrictEqual({ outcome: 'failed', reason: 'the provider refused it' });
});

test('it ends a pending wait with null once the waits drain', async () => {
  const stub = buildStubActionQueue();

  const actionID = await stub.enqueueAction({
    call: { callID: 'call-1', tool: 'test.send', input: { to: 'a' }, toolUseID: null },
    run: {
      runID: 'run-1',
      thread: 'task-1',
      logThread: 'task-1',
      tools: ['test.send'],
      model: { model: 'm', profile: 'p' },
    },
    decision: { outcome: 'allow', stage: 3, rule: null },
    callSequence: 1,
    actionHash: 'hash-1',
    deadlineAt: null,
    effects: ['send'],
  });

  const wait = stub.queue.waitForOutcome(actionID, 10_000);

  stub.drainWaits();

  expect(wait).resolves.toBeNull();
});

test('it records each wait with the timeout it was given', async () => {
  const stub = buildStubActionQueue();

  const actionID = await stub.enqueueAction({
    call: { callID: 'call-1', tool: 'test.send', input: { to: 'a' }, toolUseID: null },
    run: {
      runID: 'run-1',
      thread: 'task-1',
      logThread: 'task-1',
      tools: ['test.send'],
      model: { model: 'm', profile: 'p' },
    },
    decision: { outcome: 'allow', stage: 3, rule: null },
    callSequence: 1,
    actionHash: 'hash-1',
    deadlineAt: null,
    effects: ['send'],
  });

  stub.writeOutcome(actionID, { outcome: 'done', result: {} });

  await stub.queue.waitForOutcome(actionID, 250);

  expect(stub.waits).toStrictEqual([{ actionID, timeoutMs: 250 }]);
});

test('it rejects a wait for an action it never queued', () => {
  const stub = buildStubActionQueue();

  expect(stub.queue.waitForOutcome('action-404', 10_000)).rejects.toThrowWithMessage(
    Error,
    'the action queue holds no action action-404',
  );
});

test('it rejects a pending wait once stopped', async () => {
  const stub = buildStubActionQueue();

  const actionID = await stub.enqueueAction({
    call: { callID: 'call-1', tool: 'test.send', input: { to: 'a' }, toolUseID: null },
    run: {
      runID: 'run-1',
      thread: 'task-1',
      logThread: 'task-1',
      tools: ['test.send'],
      model: { model: 'm', profile: 'p' },
    },
    decision: { outcome: 'allow', stage: 3, rule: null },
    callSequence: 1,
    actionHash: 'hash-1',
    deadlineAt: null,
    effects: ['send'],
  });

  const wait = stub.queue.waitForOutcome(actionID, 10_000);

  stub.stop();

  expect(wait).rejects.toThrowWithMessage(Error, 'the action queue stopped');
});

test('it rejects an action queued once stopped', () => {
  const stub = buildStubActionQueue();

  stub.stop();

  expect(
    stub.queue.enqueue({
      call: { callID: 'call-1', tool: 'test.send', input: { to: 'a' }, toolUseID: null },
      run: {
        runID: 'run-1',
        thread: 'task-1',
        logThread: 'task-1',
        tools: ['test.send'],
        model: { model: 'm', profile: 'p' },
      },
      decision: { outcome: 'allow', stage: 3, rule: null },
      callSequence: 1,
      actionHash: 'hash-1',
      deadlineAt: null,
      effects: ['send'],
    }),
  ).rejects.toThrowWithMessage(Error, 'the action queue stopped');
});

test('it answers a wait with no time at once, with no outcome', async () => {
  const stub = buildStubActionQueue();

  const actionID = await stub.enqueueAction({
    call: { callID: 'call-1', tool: 'test.send', input: { to: 'a' }, toolUseID: null },
    run: {
      runID: 'run-1',
      thread: 'task-1',
      logThread: 'task-1',
      tools: ['test.send'],
      model: { model: 'm', profile: 'p' },
    },
    decision: { outcome: 'allow', stage: 3, rule: null },
    callSequence: 1,
    actionHash: 'hash-1',
    deadlineAt: null,
    effects: ['send'],
  });

  const outcome = await stub.queue.waitForOutcome(actionID, 0);

  expect(outcome).toBeNull();
});

test('it hides an open action from the first repeat reads that the option names, and shows it to the next', async () => {
  const stub = buildStubActionQueue({ missedRepeatReads: 1 });

  const run = {
    runID: 'run-1',
    thread: 'task-1',
    logThread: 'task-1',
    tools: ['test.send'],
    model: { model: 'm', profile: 'p' },
  };

  const actionID = await stub.enqueueAction({
    call: { callID: 'call-1', tool: 'test.send', input: { to: 'a' }, toolUseID: null },
    run,
    decision: { outcome: 'allow', stage: 3, rule: null },
    callSequence: 1,
    actionHash: 'hash-1',
    deadlineAt: null,
    effects: ['send'],
  });

  const query = { run, tool: 'test.send', input: { to: 'a' }, actionHash: 'hash-1' };

  const first = await stub.queue.readOpenRepeat(query);
  const second = await stub.queue.readOpenRepeat(query);

  expect(first).toBeNull();
  expect(second).toStrictEqual({ actionID, runsInStep: false });
});

test('it reads an action with no outcome yet as the pending repeat of an equal call', async () => {
  const stub = buildStubActionQueue();

  const actionID = await stub.enqueueAction({
    call: { callID: 'call-1', tool: 'test.send', input: { to: 'a' }, toolUseID: null },
    run: {
      runID: 'run-1',
      thread: 'task-1',
      logThread: 'task-1',
      tools: ['test.send'],
      model: { model: 'm', profile: 'p' },
    },
    decision: { outcome: 'allow', stage: 3, rule: null },
    callSequence: 1,
    actionHash: 'hash-1',
    deadlineAt: null,
    effects: ['send'],
  });

  const earlier = await stub.queue.readRepeat({ taskID: 'task-1', actionHash: 'hash-1' });

  expect(earlier).toStrictEqual({ actionID, status: 'pending' });
});

test('it reads no repeat for an action whose outcome was written', async () => {
  const stub = buildStubActionQueue();

  const actionID = await stub.enqueueAction({
    call: { callID: 'call-1', tool: 'test.send', input: { to: 'a' }, toolUseID: null },
    run: {
      runID: 'run-1',
      thread: 'task-1',
      logThread: 'task-1',
      tools: ['test.send'],
      model: { model: 'm', profile: 'p' },
    },
    decision: { outcome: 'allow', stage: 3, rule: null },
    callSequence: 1,
    actionHash: 'hash-1',
    deadlineAt: null,
    effects: ['send'],
  });

  stub.writeOutcome(actionID, { outcome: 'done', result: { sent: true } });

  const earlier = await stub.queue.readRepeat({ taskID: 'task-1', actionHash: 'hash-1' });

  expect(earlier).toBeNull();
});

test.each([
  ['done', { outcome: 'done', result: { sent: true } }, 'done'],
  ['failed', { outcome: 'failed', reason: 'the provider refused it' }, 'failed'],
  ['cancelled', { outcome: 'cancelled', reason: 'the task stopped' }, 'pending'],
] as const)(
  'it reads a %s action of a step the lookup names with the status the queue keeps',
  async (_title, outcome, status) => {
    const stub = buildStubActionQueue();

    const actionID = await stub.enqueueAction({
      call: { callID: 'call-1', tool: 'test.send', input: { to: 'a' }, toolUseID: null },
      run: {
        runID: 'run-1',
        thread: 'task-1',
        logThread: 'task-1',
        tools: ['test.send'],
        model: { model: 'm', profile: 'p' },
        stepRunID: 'task-1:2@1',
      },
      decision: { outcome: 'allow', stage: 3, rule: null },
      callSequence: 1,
      actionHash: 'hash-1',
      deadlineAt: null,
      effects: ['send'],
    });

    stub.writeOutcome(actionID, outcome);

    const earlier = await stub.queue.readRepeat({
      taskID: 'task-1',
      actionHash: 'hash-1',
      stepKeys: ['task-1:2', 'task-1:3'],
    });

    expect(earlier).toStrictEqual({ actionID, status });
  },
);

test('it reads an action of unknown outcome whatever step queued it', async () => {
  const stub = buildStubActionQueue();

  const actionID = await stub.enqueueAction({
    call: { callID: 'call-1', tool: 'test.send', input: { to: 'a' }, toolUseID: null },
    run: {
      runID: 'run-1',
      thread: 'task-1',
      logThread: 'task-1',
      tools: ['test.send'],
      model: { model: 'm', profile: 'p' },
      stepRunID: 'task-1:2@1',
    },
    decision: { outcome: 'allow', stage: 3, rule: null },
    callSequence: 1,
    actionHash: 'hash-1',
    deadlineAt: null,
    effects: ['send'],
  });

  stub.writeOutcome(actionID, { outcome: 'unknown', reason: 'the connection dropped' });

  const earlier = await stub.queue.readRepeat({
    taskID: 'task-1',
    actionHash: 'hash-1',
    stepKeys: ['task-1:5'],
  });

  expect(earlier).toStrictEqual({ actionID, status: 'unknown' });
});

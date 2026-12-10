import { expect, test } from 'bun:test';
import type { JSONObject } from '@heynixie/log/records';
import { readRecords, withWriteTransaction } from '@heynixie/log/records';
import { readActionProposals } from '@heynixie/policy/action';
import { readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import { buildStepRunID, writeStepCommit } from '@heynixie/tasks/runner';
import type { StartedClaim, StepInput } from '@heynixie/tasks/task';
import { claimTask, writeTaskControl } from '@heynixie/tasks/task';
import { seedDefinitionTask, seedOpenDefinitionRun } from '@heynixie/tasks/test-utils';
import { buildToolRegistry, findToolDeclaration } from '@heynixie/tools/registry';
import { runToolCall } from '@heynixie/tools/run';
import { buildMockToolDefinition, testToolTextValues } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildActionSeeder } from '../test-utils/build-action-seeder';
import { buildMockPurchaseCall } from '../test-utils/build-mock-purchase-call';
import { createTestStep } from '../test-utils/create-test-step';
import { seedAskedAction } from '../test-utils/seed-asked-action';
import { seedDeclinedProposal } from '../test-utils/seed-declined-proposal';
import { startTestActions } from '../test-utils/start-test-actions';
import type { ActionsTables, AllowedCall } from '../types';
import { buildActionQueue } from './build-action-queue';
import { claimAction } from './claim-action';
import { runActionAttempt } from './run-action-attempt';

async function setupTest() {
  const actions = await startTestActions();

  const bridge = buildActionQueue(actions.context, { ownerName: 'the owner' });

  const registry = buildToolRegistry(
    [
      buildMockToolDefinition({
        name: 'notes_wipe',
        execution: 'direct',
        declaration: { effects: ['export'] },
      }),
    ],
    testToolTextValues,
  );

  const options = {
    registry,
    decide: readStarterDecisionPoint((tool) => findToolDeclaration(registry, tool)),
    log: actions.context.log,
    definitions: actions.context.definitions,
    queue: bridge.queue,
    queuedWaitMs: 10_000,
  };

  return {
    ...actions,
    db: actions.writer.db.$extendTables<ActionsTables>(),
    bridge,

    // a model's call of a tool in the task run that the claim holds, through the real queue
    callTool: (claim: StartedClaim, tool: string, input: JSONObject) =>
      runToolCall(
        { tool, input, toolUseID: 'toolu_1' },
        {
          runID: 'run-1',
          thread: claim.lease.workID,
          logThread: claim.lease.workID,
          tools: ['notes_wipe'],
          model: { model: 'model-a', profile: 'chat-direct' },
          stepRunID: buildStepRunID(claim),
        },
        options,
      ),

    // the question that a retry of the purchase asks the queue about a task's run
    buildBuyQuery: (taskID: string, call: AllowedCall) => ({
      run: {
        runID: taskID,
        thread: taskID,
        logThread: taskID,
        tools: [call.tool],
        model: { model: 'model-a', profile: 'chat-direct' },
      },
      tool: call.tool,
      input: call.arguments,
      actionHash: call.actionHash,
    }),
  };
}

test('it queues a call that a step makes under that step and returns its action ID', async () => {
  const ctx = await setupTest();
  const claim = await createTestStep(ctx.context);

  const stepInput: StepInput = {
    run: null,
    taskID: claim.lease.workID,
    stepKey: claim.stepKey,
    startSequence: 1,
    holdEndingsWhen: () => {},
    lease: claim.lease,
    inbox: [],
    wake: claim.wake,
    sessionBoundary: null,
    signal: new AbortController().signal,
    interrupt: new AbortController().signal,
  };

  const queue = buildActionQueue(ctx.context, { ownerName: 'the owner' });

  const step = queue.trackSteps(async () => {
    const actionID = await queue.queue.enqueue({
      call: { callID: 'call-1', tool: 'test.send', input: { to: 'team' }, toolUseID: null },
      run: {
        runID: stepInput.taskID,
        thread: stepInput.taskID,
        logThread: stepInput.taskID,
        tools: ['test.send'],
        model: { model: 'model-a', profile: 'chat-direct' },
        stepRunID: buildStepRunID(stepInput),
      },
      decision: { outcome: 'allow', stage: 3, rule: { id: 'test.allow-send', revision: 1 } },
      callSequence: 1,
      actionHash: 'hash-1',
      deadlineAt: null,
      effects: ['send'],
    });

    invariant(actionID.status === 'queued');

    return { next: 'wait', records: [], acknowledged: [], sessionBoundary: actionID.actionID };
  });

  const result = await step(stepInput);
  const actions = await ctx.db.selectFrom('actions').selectAll().execute();

  expect(actions).toMatchObject([
    {
      action_id: result.sessionBoundary,
      task_id: stepInput.taskID,
      step_key: stepInput.stepKey,
      action_hash: 'hash-1',
      tool: 'test.send',
      status: 'pending',
    },
  ]);
});

test("it queues nothing for a call whose step's own check refuses after the lease check", async () => {
  const ctx = await setupTest();
  const claim = await createTestStep(ctx.context);

  const stepInput: StepInput = {
    run: null,
    taskID: claim.lease.workID,
    stepKey: claim.stepKey,
    startSequence: 1,
    holdEndingsWhen: () => {},
    lease: claim.lease,
    inbox: [],
    wake: claim.wake,
    sessionBoundary: null,
    signal: new AbortController().signal,
    interrupt: new AbortController().signal,
  };

  const queue = buildActionQueue(ctx.context, { ownerName: 'the owner' });

  const step = queue.trackSteps(async () => {
    await queue.queue.enqueue({
      call: { callID: 'call-1', tool: 'test.send', input: { to: 'team' }, toolUseID: null },
      run: {
        runID: stepInput.taskID,
        thread: stepInput.taskID,
        logThread: stepInput.taskID,
        tools: ['test.send'],
        model: { model: 'model-a', profile: 'chat-direct' },
        stepRunID: buildStepRunID(stepInput),
        requireUncut: () =>
          Promise.reject(new Error('a forget finished after the step claimed the task')),
      },
      decision: { outcome: 'allow', stage: 3, rule: { id: 'test.allow-send', revision: 1 } },
      callSequence: 1,
      actionHash: 'hash-1',
      deadlineAt: null,
      effects: ['send'],
    });

    return { next: 'wait', records: [], acknowledged: [], sessionBoundary: null };
  });

  const refused = await step(stepInput).catch((error: unknown) => error);
  const actions = await ctx.db.selectFrom('actions').select('action_id').execute();

  expect({ refused, actions }).toStrictEqual({ refused: expect.any(Error), actions: [] });
});

test('it returns the action a step queued when its rerun makes the same call', async () => {
  const ctx = await setupTest();
  const claim = await createTestStep(ctx.context);

  const stepInput: StepInput = {
    run: null,
    taskID: claim.lease.workID,
    stepKey: claim.stepKey,
    startSequence: 1,
    holdEndingsWhen: () => {},
    lease: claim.lease,
    inbox: [],
    wake: claim.wake,
    sessionBoundary: null,
    signal: new AbortController().signal,
    interrupt: new AbortController().signal,
  };

  const queue = buildActionQueue(ctx.context, { ownerName: 'the owner' });

  const sendCall = () =>
    queue.queue.enqueue({
      call: { callID: 'call-1', tool: 'test.send', input: { to: 'team' }, toolUseID: null },
      run: {
        runID: stepInput.taskID,
        thread: stepInput.taskID,
        logThread: stepInput.taskID,
        tools: ['test.send'],
        model: { model: 'model-a', profile: 'chat-direct' },
        stepRunID: buildStepRunID(stepInput),
      },
      decision: { outcome: 'allow', stage: 3, rule: { id: 'test.allow-send', revision: 1 } },
      callSequence: 1,
      actionHash: 'hash-1',
      deadlineAt: null,
      effects: ['send'],
    });

  const step = queue.trackSteps(async () => {
    const first = await sendCall();
    const rerun = await sendCall();

    return {
      next: 'wait',
      records: [],
      acknowledged: [],
      sessionBoundary: JSON.stringify([first, rerun]),
    };
  });

  const result = await step(stepInput);
  const actions = await ctx.db.selectFrom('actions').select('action_id').execute();

  const [first, rerun] = z.array(z.unknown()).parse(JSON.parse(String(result.sessionBoundary)));

  expect(actions).toHaveLength(1);
  expect(rerun).toStrictEqual(first);
});

test('it refuses a call on a thread where no step runs', async () => {
  const ctx = await setupTest();
  const claim = await createTestStep(ctx.context);

  const stepInput: StepInput = {
    run: null,
    taskID: claim.lease.workID,
    stepKey: claim.stepKey,
    startSequence: 1,
    holdEndingsWhen: () => {},
    lease: claim.lease,
    inbox: [],
    wake: claim.wake,
    sessionBoundary: null,
    signal: new AbortController().signal,
    interrupt: new AbortController().signal,
  };

  const queue = buildActionQueue(ctx.context, { ownerName: 'the owner' });

  expect(
    queue.queue.enqueue({
      call: { callID: 'call-1', tool: 'test.send', input: { to: 'team' }, toolUseID: null },
      run: {
        runID: stepInput.taskID,
        thread: stepInput.taskID,
        logThread: stepInput.taskID,
        tools: ['test.send'],
        model: { model: 'model-a', profile: 'chat-direct' },
        stepRunID: buildStepRunID(stepInput),
      },
      decision: { outcome: 'allow', stage: 3, rule: { id: 'test.allow-send', revision: 1 } },
      callSequence: 1,
      actionHash: 'hash-1',
      deadlineAt: null,
      effects: ['send'],
    }),
  ).rejects.toThrow(`no step of ${stepInput.taskID} runs, so its call queues nothing`);
});

test('it forgets the step once it ends, so a later call queues nothing', async () => {
  const ctx = await setupTest();
  const claim = await createTestStep(ctx.context);

  const stepInput: StepInput = {
    run: null,
    taskID: claim.lease.workID,
    stepKey: claim.stepKey,
    startSequence: 1,
    holdEndingsWhen: () => {},
    lease: claim.lease,
    inbox: [],
    wake: claim.wake,
    sessionBoundary: null,
    signal: new AbortController().signal,
    interrupt: new AbortController().signal,
  };

  const queue = buildActionQueue(ctx.context, { ownerName: 'the owner' });

  const step = queue.trackSteps(() =>
    Promise.resolve({ next: 'wait', records: [], acknowledged: [] }),
  );

  await step(stepInput);

  expect(
    queue.queue.enqueue({
      call: { callID: 'call-1', tool: 'test.send', input: { to: 'team' }, toolUseID: null },
      run: {
        runID: stepInput.taskID,
        thread: stepInput.taskID,
        logThread: stepInput.taskID,
        tools: ['test.send'],
        model: { model: 'model-a', profile: 'chat-direct' },
        stepRunID: buildStepRunID(stepInput),
      },
      decision: { outcome: 'allow', stage: 3, rule: { id: 'test.allow-send', revision: 1 } },
      callSequence: 1,
      actionHash: 'hash-1',
      deadlineAt: null,
      effects: ['send'],
    }),
  ).rejects.toThrow(`no step of ${stepInput.taskID} runs, so its call queues nothing`);
});

test('it refuses a call from a step whose claim a takeover replaced, and queues nothing', async () => {
  const ctx = await setupTest();
  const claim = await createTestStep(ctx.context);

  const stepInput: StepInput = {
    run: null,
    taskID: claim.lease.workID,
    stepKey: claim.stepKey,
    startSequence: 1,
    holdEndingsWhen: () => {},
    lease: claim.lease,
    inbox: [],
    wake: claim.wake,
    sessionBoundary: null,
    signal: new AbortController().signal,
    interrupt: new AbortController().signal,
  };

  const queue = buildActionQueue(ctx.context, { ownerName: 'the owner' });

  const takeover = {
    ...stepInput,
    lease: { ...stepInput.lease, generation: stepInput.lease.generation + 1 },
  };

  const step = queue.trackSteps(async () => {
    await queue.queue.enqueue({
      call: { callID: 'call-1', tool: 'test.send', input: { to: 'team' }, toolUseID: null },
      run: {
        runID: stepInput.taskID,
        thread: stepInput.taskID,
        logThread: stepInput.taskID,
        tools: ['test.send'],
        model: { model: 'model-a', profile: 'chat-direct' },
        stepRunID: buildStepRunID(stepInput),
      },
      decision: { outcome: 'allow', stage: 3, rule: { id: 'test.allow-send', revision: 1 } },
      callSequence: 1,
      actionHash: 'hash-1',
      deadlineAt: null,
      effects: ['send'],
    });

    return { next: 'wait', records: [], acknowledged: [] };
  });

  expect(step(takeover)).rejects.toThrow(
    `the call comes from no step that holds ${stepInput.taskID}'s claim, so it queues nothing`,
  );

  const actions = await ctx.db.selectFrom('actions').select('action_id').execute();

  expect(actions).toStrictEqual([]);
});

test('it refuses a call that carries no step run ID, and queues nothing', async () => {
  const ctx = await setupTest();
  const claim = await createTestStep(ctx.context);

  const stepInput: StepInput = {
    run: null,
    taskID: claim.lease.workID,
    stepKey: claim.stepKey,
    startSequence: 1,
    holdEndingsWhen: () => {},
    lease: claim.lease,
    inbox: [],
    wake: claim.wake,
    sessionBoundary: null,
    signal: new AbortController().signal,
    interrupt: new AbortController().signal,
  };

  const queue = buildActionQueue(ctx.context, { ownerName: 'the owner' });

  const step = queue.trackSteps(async () => {
    await queue.queue.enqueue({
      call: { callID: 'call-1', tool: 'test.send', input: { to: 'team' }, toolUseID: null },
      run: {
        runID: stepInput.taskID,
        thread: stepInput.taskID,
        logThread: stepInput.taskID,
        tools: ['test.send'],
        model: { model: 'model-a', profile: 'chat-direct' },
      },
      decision: { outcome: 'allow', stage: 3, rule: { id: 'test.allow-send', revision: 1 } },
      callSequence: 1,
      actionHash: 'hash-1',
      deadlineAt: null,
      effects: ['send'],
    });

    return { next: 'wait', records: [], acknowledged: [] };
  });

  expect(step(stepInput)).rejects.toThrow(
    `the call comes from no step that holds ${stepInput.taskID}'s claim, so it queues nothing`,
  );

  const actions = await ctx.db.selectFrom('actions').select('action_id').execute();

  expect(actions).toStrictEqual([]);
});

test('it gives no outcome for an action still pending when the wait ends', async () => {
  const ctx = await setupTest();
  const claim = await createTestStep(ctx.context);

  const stepInput: StepInput = {
    run: null,
    taskID: claim.lease.workID,
    stepKey: claim.stepKey,
    startSequence: 1,
    holdEndingsWhen: () => {},
    lease: claim.lease,
    inbox: [],
    wake: claim.wake,
    sessionBoundary: null,
    signal: new AbortController().signal,
    interrupt: new AbortController().signal,
  };

  const queue = buildActionQueue(ctx.context, { ownerName: 'the owner' });

  const step = queue.trackSteps(async () => {
    const actionID = await queue.queue.enqueue({
      call: { callID: 'call-1', tool: 'test.send', input: { to: 'team' }, toolUseID: null },
      run: {
        runID: stepInput.taskID,
        thread: stepInput.taskID,
        logThread: stepInput.taskID,
        tools: ['test.send'],
        model: { model: 'model-a', profile: 'chat-direct' },
        stepRunID: buildStepRunID(stepInput),
      },
      decision: { outcome: 'allow', stage: 3, rule: { id: 'test.allow-send', revision: 1 } },
      callSequence: 1,
      actionHash: 'hash-1',
      deadlineAt: null,
      effects: ['send'],
    });

    invariant(actionID.status === 'queued');

    return { next: 'wait', records: [], acknowledged: [], sessionBoundary: actionID.actionID };
  });

  const result = await step(stepInput);
  const outcome = await queue.queue.waitForOutcome(String(result.sessionBoundary), 0);

  expect(outcome).toBeNull();
});

test.each([
  [
    'done',
    { kind: 'success', result: { delivered: true } },
    { outcome: 'done', result: { delivered: true } },
  ],
  [
    'done with a picture',
    {
      kind: 'success',
      result: { delivered: true },
      images: [{ mediaType: 'image/png', bytes: new Uint8Array([137, 80, 78, 71]) }],
    },
    {
      outcome: 'done',
      result: { delivered: true },
      images: [{ mediaType: 'image/png', bytes: new Uint8Array([137, 80, 78, 71]) }],
    },
  ],
  [
    'failed',
    { kind: 'refused', reason: 'no such address' },
    { outcome: 'failed', reason: 'no such address' },
  ],
  [
    'unknown',
    { kind: 'ambiguous', reason: 'the connection dropped' },
    { outcome: 'unknown', reason: 'The owner was asked whether this happened' },
  ],
] as const)(
  'it gives the outcome of an action that settled as %s',
  async (_status, response, expected) => {
    const ctx = await setupTest();
    const claim = await createTestStep(ctx.context);

    const stepInput: StepInput = {
      run: null,
      taskID: claim.lease.workID,
      stepKey: claim.stepKey,
      startSequence: 1,
      holdEndingsWhen: () => {},
      lease: claim.lease,
      inbox: [],
      wake: claim.wake,
      sessionBoundary: null,
      signal: new AbortController().signal,
      interrupt: new AbortController().signal,
    };

    const queue = buildActionQueue(ctx.context, { ownerName: 'the owner' });

    const step = queue.trackSteps(async () => {
      const actionID = await queue.queue.enqueue({
        call: { callID: 'call-1', tool: 'test.send', input: { to: 'team' }, toolUseID: null },
        run: {
          runID: stepInput.taskID,
          thread: stepInput.taskID,
          logThread: stepInput.taskID,
          tools: ['test.send'],
          model: { model: 'model-a', profile: 'chat-direct' },
          stepRunID: buildStepRunID(stepInput),
        },
        decision: { outcome: 'allow', stage: 3, rule: { id: 'test.allow-send', revision: 1 } },
        callSequence: 1,
        actionHash: 'hash-1',
        deadlineAt: null,
        effects: ['send'],
      });

      invariant(actionID.status === 'queued');

      return { next: 'wait', records: [], acknowledged: [], sessionBoundary: actionID.actionID };
    });

    const result = await step(stepInput);
    const lease = await claimAction(ctx.context, { holder: 'action-runner', leaseMs: 60_000 });

    if (lease === null) {
      throw new Error('the queued action was not claimable');
    }

    await runActionAttempt(ctx.context, lease, {
      connectors: new Map([['test.send', { run: () => Promise.resolve(response) }]]),
      leaseMs: 60_000,
    });

    const outcome = await queue.queue.waitForOutcome(String(result.sessionBoundary), 0);

    expect(outcome).toStrictEqual(expected);
  },
);

test('it gives a cancelled outcome for an action that a stop of its task cancelled', async () => {
  const ctx = await setupTest();
  const claim = await createTestStep(ctx.context);

  const stepInput: StepInput = {
    run: null,
    taskID: claim.lease.workID,
    stepKey: claim.stepKey,
    startSequence: 1,
    holdEndingsWhen: () => {},
    lease: claim.lease,
    inbox: [],
    wake: claim.wake,
    sessionBoundary: null,
    signal: new AbortController().signal,
    interrupt: new AbortController().signal,
  };

  const queue = buildActionQueue(ctx.context, { ownerName: 'the owner' });

  const step = queue.trackSteps(async () => {
    const actionID = await queue.queue.enqueue({
      call: { callID: 'call-1', tool: 'test.send', input: { to: 'team' }, toolUseID: null },
      run: {
        runID: stepInput.taskID,
        thread: stepInput.taskID,
        logThread: stepInput.taskID,
        tools: ['test.send'],
        model: { model: 'model-a', profile: 'chat-direct' },
        stepRunID: buildStepRunID(stepInput),
      },
      decision: { outcome: 'allow', stage: 3, rule: { id: 'test.allow-send', revision: 1 } },
      callSequence: 1,
      actionHash: 'hash-1',
      deadlineAt: null,
      effects: ['send'],
    });

    invariant(actionID.status === 'queued');

    return { next: 'wait', records: [], acknowledged: [], sessionBoundary: actionID.actionID };
  });

  const result = await step(stepInput);

  await writeTaskControl(ctx.context, { taskID: stepInput.taskID, control: 'stop' });

  const outcome = await queue.queue.waitForOutcome(String(result.sessionBoundary), 0);

  expect(outcome).toStrictEqual({
    outcome: 'cancelled',
    reason: 'the task was stopped before it ran',
  });
});

test.each([
  ['an action that the step runs', true],
  ['an action of the action runner', false],
] as const)('it reports %s as an open repeat that says who runs it', async (_name, runsInStep) => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const seed = buildActionSeeder({ context: ctx.context });

  const queued = runsInStep
    ? await seed.inStepAction({ step })
    : await seed.action({ step, actionHash: 'sha256:send-1' });

  const queue = buildActionQueue(ctx.context, { ownerName: 'the owner' });

  const repeat = await queue.queue.readOpenRepeat({
    run: {
      runID: step.lease.workID,
      thread: step.lease.workID,
      logThread: step.lease.workID,
      tools: ['test.send'],
      model: { model: 'model-a', profile: 'chat-direct' },
    },
    tool: 'test.send',
    input: {},
    actionHash: queued.action_hash,
  });

  expect(repeat).toStrictEqual({ actionID: queued.action_id, runsInStep });
});

test('it reports an approved action that no run has settled to the transaction that would write a proposal', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const seed = buildActionSeeder({ context: ctx.context });

  const queued = await seed.action({ step, actionHash: 'sha256:send-1' });

  const queue = buildActionQueue(ctx.context, { ownerName: 'the owner' });

  const open = await withWriteTransaction(ctx.context.log.writer, (tx) =>
    queue.queue.readOpenAsk(tx, {
      run: {
        runID: step.lease.workID,
        thread: step.lease.workID,
        logThread: step.lease.workID,
        tools: ['test.send'],
        model: { model: 'model-a', profile: 'chat-direct' },
      },
      tool: 'test.send',
      input: {},
      actionHash: queued.action_hash,
    }),
  );

  expect(open).toStrictEqual({
    kind: 'action',
    repeat: { actionID: queued.action_id, runsInStep: false },
  });
});

test('it reports the decline of the same action earlier in the task run to the transaction that would write a proposal', async () => {
  const ctx = await setupTest();

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'weekly-shop',
    definitionHash: 'hash-1',
  });

  const step = await seedOpenDefinitionRun(ctx.context, {
    taskID,
    definitionID: 'weekly-shop',
    definitionHash: 'hash-1',
  });

  const call = buildMockPurchaseCall(step, 6_000_000);

  const asked = await seedAskedAction(ctx.context, call);

  await seedDeclinedProposal(ctx.context, asked.shortID);

  const queue = buildActionQueue(ctx.context, { ownerName: 'the owner' });

  const open = await withWriteTransaction(ctx.context.log.writer, (tx) =>
    queue.queue.readOpenAsk(tx, ctx.buildBuyQuery(taskID, call)),
  );

  expect(open).toStrictEqual({ kind: 'declined', shortID: asked.shortID });
});

test('it reports no decline once a new run of the task has opened', async () => {
  const ctx = await setupTest();

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'weekly-shop',
    definitionHash: 'hash-1',
  });

  const seed = { taskID, definitionID: 'weekly-shop', definitionHash: 'hash-1' };

  const first = await seedOpenDefinitionRun(ctx.context, seed);

  const call = buildMockPurchaseCall(first, 6_000_000);

  const asked = await seedAskedAction(ctx.context, call);

  await seedDeclinedProposal(ctx.context, asked.shortID);

  const queue = buildActionQueue(ctx.context, { ownerName: 'the owner' });

  const before = await withWriteTransaction(ctx.context.log.writer, (tx) =>
    queue.queue.readOpenAsk(tx, ctx.buildBuyQuery(taskID, call)),
  );

  await writeStepCommit(ctx.context, first, {
    next: 'wait',
    records: [],
    acknowledged: [],
    run: { activity: 'worked', report: { summary: 'Done.' } },
  });

  await seedOpenDefinitionRun(ctx.context, seed);

  const after = await withWriteTransaction(ctx.context.log.writer, (tx) =>
    queue.queue.readOpenAsk(tx, ctx.buildBuyQuery(taskID, call)),
  );

  expect([before, after]).toStrictEqual([{ kind: 'declined', shortID: asked.shortID }, null]);
});

test('it answers a retried tool call that the owner declined in this run with the earlier short ID, and writes no second proposal', async () => {
  const ctx = await setupTest();

  const taskID = await seedDefinitionTask(ctx, {
    definitionID: 'weekly-shop',
    definitionHash: 'hash-1',
  });

  const claim = await seedOpenDefinitionRun(ctx.context, {
    taskID,
    definitionID: 'weekly-shop',
    definitionHash: 'hash-1',
  });

  const asked = await ctx.callTool(claim, 'notes_wipe', { query: 'old' });
  const [proposal] = await readActionProposals(ctx.writer.db);

  invariant(proposal, 'the call asked the owner');

  await seedDeclinedProposal(ctx.context, proposal.shortID);

  const retried = await ctx.callTool(claim, 'notes_wipe', { query: 'old' });
  const records = await readRecords(ctx.context.log, { afterSequence: 0 });

  expect(asked.content).toStrictEqual([
    { type: 'text', text: expect.stringContaining(proposal.shortID) },
  ]);

  expect(retried).toStrictEqual({
    content: [
      {
        type: 'text',
        text: `denied: the user declined this same action earlier in this run (\`${proposal.shortID}\`), so it asks nothing more. Do not propose it again.`,
      },
    ],
    isError: true,
  });

  expect(records.filter((entry) => entry.record.kind === 'policy.action_proposed')).toHaveLength(1);
});

test('it keeps one action for a call that a turn makes again 2 steps after the step that queued it', async () => {
  const ctx = await setupTest();
  const first = await createTestStep(ctx.context);

  const queue = buildActionQueue(ctx.context, { ownerName: 'the owner' });
  const queuedIDs: string[] = [];

  const firstInput: StepInput = {
    run: null,
    taskID: first.lease.workID,
    stepKey: first.stepKey,
    startSequence: 1,
    holdEndingsWhen: () => {},
    lease: first.lease,
    inbox: [],
    wake: first.wake,
    sessionBoundary: null,
    signal: new AbortController().signal,
    interrupt: new AbortController().signal,
  };

  const queueInFirst = queue.trackSteps(async () => {
    const queued = await queue.queue.enqueue({
      call: { callID: 'call-1', tool: 'test.send', input: { to: 'team' }, toolUseID: null },
      run: {
        runID: firstInput.taskID,
        thread: firstInput.taskID,
        logThread: firstInput.taskID,
        tools: ['test.send'],
        model: { model: 'model-a', profile: 'chat-direct' },
        stepRunID: buildStepRunID(firstInput),
        turnStepKeys: [first.stepKey],
      },
      decision: { outcome: 'allow', stage: 3, rule: { id: 'test.allow-send', revision: 1 } },
      callSequence: 1,
      actionHash: 'hash-1',
      deadlineAt: null,
      effects: ['send'],
    });

    queuedIDs.push(queued.actionID);

    return { next: 'continue', records: [], acknowledged: [] };
  });

  await queueInFirst(firstInput);
  await writeStepCommit(ctx.context, first, { next: 'continue', records: [], acknowledged: [] });

  const lease = await claimAction(ctx.context, { holder: 'action-runner', leaseMs: 60_000 });

  invariant(lease);

  await runActionAttempt(ctx.context, lease, {
    connectors: new Map([
      ['test.send', { run: () => Promise.resolve({ kind: 'success', result: { sent: true } }) }],
    ]),
    leaseMs: 60_000,
  });

  const second = await claimTask(ctx.context, { holder: 'step-runner', leaseMs: 60_000 });

  invariant(second);

  await writeStepCommit(ctx.context, second, { next: 'continue', records: [], acknowledged: [] });

  const third = await claimTask(ctx.context, { holder: 'step-runner', leaseMs: 60_000 });

  invariant(third);

  const thirdInput: StepInput = {
    run: null,
    taskID: third.lease.workID,
    stepKey: third.stepKey,
    startSequence: 1,
    holdEndingsWhen: () => {},
    lease: third.lease,
    inbox: [],
    wake: third.wake,
    sessionBoundary: null,
    signal: new AbortController().signal,
    interrupt: new AbortController().signal,
  };

  const queueInThird = queue.trackSteps(async () => {
    const queued = await queue.queue.enqueue({
      call: { callID: 'call-2', tool: 'test.send', input: { to: 'team' }, toolUseID: null },
      run: {
        runID: thirdInput.taskID,
        thread: thirdInput.taskID,
        logThread: thirdInput.taskID,
        tools: ['test.send'],
        model: { model: 'model-a', profile: 'chat-direct' },
        stepRunID: buildStepRunID(thirdInput),
        turnStepKeys: [first.stepKey, second.stepKey, third.stepKey],
      },
      decision: { outcome: 'allow', stage: 3, rule: { id: 'test.allow-send', revision: 1 } },
      callSequence: 5,
      actionHash: 'hash-1',
      deadlineAt: null,
      effects: ['send'],
    });

    queuedIDs.push(queued.actionID);

    return { next: 'wait', records: [], acknowledged: [] };
  });

  await queueInThird(thirdInput);

  const actions = await ctx.db.selectFrom('actions').select(['action_id', 'status']).execute();

  expect(actions).toStrictEqual([{ action_id: expect.any(String), status: 'done' }]);

  expect(queuedIDs).toStrictEqual(
    actions.flatMap((action) => [action.action_id, action.action_id]),
  );
});

test('it reads the earlier action of a step the lookup names, with its status, and queues nothing', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const seed = buildActionSeeder({ context: ctx.context });

  const done = await seed.doneAction({ step, actionHash: 'hash-1' });

  const earlier = await ctx.bridge.queue.readRepeat({
    taskID: step.lease.workID,
    actionHash: 'hash-1',
    stepKeys: [step.stepKey],
  });

  const actions = await ctx.db.selectFrom('actions').select('action_id').execute();

  expect(earlier).toStrictEqual({ actionID: done.action_id, status: 'done' });
  expect(actions).toHaveLength(1);
});

test.each([
  ['names no step', {}],
  ['names only other steps', { stepKeys: ['other-task:7'] }],
])('it reads no settled action when the lookup %s', async (_title, steps) => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const seed = buildActionSeeder({ context: ctx.context });

  await seed.failedAction({ step, actionHash: 'hash-1' });

  const earlier = await ctx.bridge.queue.readRepeat({
    taskID: step.lease.workID,
    actionHash: 'hash-1',
    ...steps,
  });

  expect(earlier).toBeNull();
});

test.each([
  ['names no step', {}],
  ['names only other steps', { stepKeys: ['other-task:7'] }],
])(
  'it reads a pending action of the task whatever step queued it, when the lookup %s',
  async (_title, steps) => {
    const ctx = await setupTest();
    const step = await createTestStep(ctx.context);

    const seed = buildActionSeeder({ context: ctx.context });

    const pending = await seed.action({ step, actionHash: 'hash-1' });

    const earlier = await ctx.bridge.queue.readRepeat({
      taskID: step.lease.workID,
      actionHash: 'hash-1',
      ...steps,
    });

    expect(earlier).toStrictEqual({ actionID: pending.action_id, status: 'pending' });
  },
);

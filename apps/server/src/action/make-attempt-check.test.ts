import { expect, test } from 'bun:test';
import { runInStepActions } from '@heynixie/actions';
import {
  buildActionSeeder,
  createTestStep,
  queueTestAction,
  readTestAction,
  startTestActions,
} from '@heynixie/actions/test-utils';
import { codingActionDeclarations, codingDeclarations } from '@heynixie/coding';
import { buildDeviceTools, createDeviceStreams } from '@heynixie/devices';
import {
  parseJSONObject,
  readRecords,
  withWriteTransaction,
  writeRecords,
} from '@heynixie/log/records';
import { actionProposedCodec, buildActionProposalInput } from '@heynixie/policy/action';
import type { PolicyPlace } from '@heynixie/policy/place';
import type { EffectDeclaration, RuleEntry } from '@heynixie/policy/rules';
import { makeDecisionPoint } from '@heynixie/policy/rules';
import { buildRuleEntry, readStarterRules } from '@heynixie/policy/test-utils';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { toolCalledCodec } from '@heynixie/tools/records';
import { buildToolRegistry } from '@heynixie/tools/registry';
import type { ApprovedCallRequest } from '@heynixie/tools/run';
import { buildMockVariantToolDefinition, testToolTextValues } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { makeAttemptCheck } from './make-attempt-check';

interface PinnedVersion {
  pinHash: string;
  definitionsHash: string | null;
}

interface RunnerActionInput {
  tool: string;
  args: object;
  sequence: number;
  stepKey?: string;
}

async function setupTest(pinnedName = 'board.pin') {
  const actions = await startTestActions();

  const tool: ToolDefinition = defineTool({
    name: 'notes.post',
    description: 'Posts a note to the shared board.',
    input: z.looseObject({ text: z.string() }),
    output: z.looseObject({}),
    execution: 'queued',
    declaration: {
      effects: ['send'],
      destinations: [],
      amount: null,
      content: ['text'],
      results: {},
    },
    run: () => Promise.reject(new Error('notes.post runs as an action, never inside the turn')),
  });

  const reader: ToolDefinition = defineTool({
    name: 'notes.read',
    description: 'Reads the notes on the shared board.',
    input: z.looseObject({ board: z.string() }),
    output: z.looseObject({}),
    execution: 'direct',
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: [],
      results: {},
    },
    run: () => Promise.reject(new Error('the test runs notes.read through its runCall')),
  });

  const mailer: ToolDefinition = defineTool({
    name: 'mail.send',
    description: 'Sends a note by mail.',
    input: z.looseObject({ to: z.string() }),
    output: z.looseObject({}),
    execution: 'queued',
    declaration: {
      effects: ['send'],
      destinations: ['to'],
      amount: null,
      content: [],
      results: {},
    },
    run: () => Promise.reject(new Error('mail.send runs as an action, never inside the turn')),
  });

  const pinned: ToolDefinition = defineTool({
    name: pinnedName,
    description: 'Pins a note to the shared board.',
    input: z.looseObject({ text: z.string() }),
    output: z.looseObject({}),
    execution: 'queued',
    declaration: {
      effects: ['send'],
      destinations: [],
      amount: null,
      content: ['text'],
      results: {},
    },
    pinHash: 'pin-2',
    definitionsHash: 'snapshot-2',
    run: () => Promise.reject(new Error('A pinned send runs as an action, never inside the turn')),
  });

  const rules: RuleEntry[] = [];
  const places: PolicyPlace[] = [];

  const snapshotTools = new Map<string, EffectDeclaration>();
  const taskDestinations = new Map<string, readonly string[]>();

  const streams = createDeviceStreams({ clock: actions.clock });

  const check = makeAttemptCheck({
    log: actions.context.log,
    clock: actions.clock,
    definitions: actions.context.definitions,
    findRunnerDeclaration: (name) => codingActionDeclarations.get(name) ?? null,
    registry: buildToolRegistry(
      [
        tool,
        pinned,
        reader,
        mailer,
        ...buildDeviceTools({
          log: actions.context.log,
          definitions: actions.context.definitions,
          clock: actions.clock,
          streams,
          readCallSession: () => Promise.resolve(null),
          readProjects: () => {
            throw new Error('An attempt must check the hosts the user approved.');
          },
        }).filter((entry) => entry.name !== pinnedName),
        buildMockVariantToolDefinition({
          execution: 'queued',
          declaration: { effects: ['send'] },
          variants: {
            pick: () => 'risky',
            declarations: {
              risky: {
                effects: ['send'],
                destinations: [],
                amount: null,
                content: ['query'],
                results: { text: 'owner_data' },
              },
            },
          },
        }),
      ],
      testToolTextValues,
    ),
    decisions: (findDeclaration) =>
      makeDecisionPoint({
        findDeclaration,
        readInputs: () => Promise.resolve({ rules, places, tools: snapshotTools }),
        readTaskDestinations: (hash) => Promise.resolve(taskDestinations.get(hash) ?? []),
      }),
  });

  return {
    ...actions,
    check,
    rules,
    places,
    snapshotTools,
    taskDestinations,
    queueJobMail: async (definitionHash: string) => {
      const step = await createTestStep(actions.context);

      rules.push({
        id: 'allow-sends',
        revision: 1,
        rule: {
          id: 'allow-sends',
          outcome: 'allow',
          effects: ['send'],
          destinations: ['@task'],
        },
      });

      const [called] = await writeRecords(actions.context.log, [
        {
          kind: toolCalledCodec.kind,
          definitions: { snapshotHash: 'sha256:test' },
          thread: step.lease.workID,
          payload: toolCalledCodec.encode({
            callID: 'call-job-mail',
            runID: 'run-1',
            toolUseID: 'toolu_1',
            tool: 'mail.send',
            model: 'claude-test-1',
            profile: 'chat-direct',
          }),
          decision: {
            outcome: 'allow',
            stage: 5,
            rule: null,
            inputs: {
              toolList: ['mail.send'],
              context: 'task',
              definitionID: 'board-notes',
              definitionHash,
              sources: ['task'],
              turnMessageSequence: null,
            },
          },
          erasable: {
            input: { to: 'sam@example.org' },
            destinations: [{ value: 'sam@example.org' }],
          },
        },
      ]);

      invariant(called, 'the call is recorded');

      const queued = await queueTestAction(actions.context, {
        step,
        tool: 'mail.send',
        actionHash: 'sha256:job-mail-1',
        arguments: { to: 'sam@example.org' },
        decision: { outcome: 'allow', stage: 5, rule: null },
        callSequence: called.sequence,
      });

      const action = await readTestAction(actions.writer, queued.actionID);

      return check({
        action,
        arguments: { to: 'sam@example.org' },
        proposalID: action.action_id,
        version: {},
      });
    },
    queuePinnedCall: async (version: PinnedVersion, covered?: PinnedVersion) => {
      const step = await createTestStep(actions.context);

      const [called] = await writeRecords(actions.context.log, [
        {
          kind: toolCalledCodec.kind,
          definitions: { snapshotHash: 'sha256:test' },
          thread: step.lease.workID,
          payload: toolCalledCodec.encode({
            callID: 'call-pin',
            runID: 'run-1',
            toolUseID: 'toolu_1',
            tool: pinnedName,
            model: 'claude-test-1',
            profile: 'chat-direct',
            pinHash: version.pinHash,
            ...(version.definitionsHash === null
              ? {}
              : { definitionsHash: version.definitionsHash }),
          }),
          decision: {
            outcome: 'allow',
            stage: 9,
            rule: { id: 'allow-board', revision: 1 },
            inputs: {
              toolList: [pinnedName],
              context: 'task',
              definitionID: 'board-notes',
              sources: ['task'],
              turnMessageSequence: null,
            },
          },
          erasable: {
            input: { text: 'Boat is ready' },
            destinations: [{ value: 'board.example' }],
          },
        },
      ]);

      invariant(called, 'the call is recorded');

      const queued = await queueTestAction(actions.context, {
        step,
        tool: pinnedName,
        actionHash: 'sha256:pin-1',
        arguments: { text: 'Boat is ready' },
        decision: { outcome: 'allow', stage: 9, rule: { id: 'allow-board', revision: 1 } },
        callSequence: called.sequence,
      });

      const action = await readTestAction(actions.writer, queued.actionID);

      rules.push({
        id: 'allow-board',
        revision: 1,
        rule: { id: 'allow-board', outcome: 'allow', tools: [pinnedName] },
      });

      const answered = covered ?? version;

      return check({
        action,
        arguments: { text: 'Boat is ready' },
        proposalID: action.action_id,
        version: {
          pinHash: answered.pinHash,
          ...(answered.definitionsHash === null
            ? {}
            : { definitionsHash: answered.definitionsHash }),
        },
      });
    },
    queueRunnerAction: async (taskID: string, action: RunnerActionInput) => {
      const queue = actions.context.queueRunnerActions;

      invariant(queue, 'the test actions queue runner actions');

      const [actionID] = await withWriteTransaction(actions.writer, (tx) =>
        queue(tx, {
          taskID,
          stepKey: action.stepKey ?? 'ended:stopped',
          actions: [
            {
              tool: action.tool,
              args: parseJSONObject(JSON.stringify(action.args)),
              hashParts: ['stop'],
              causedBy: { kind: 'record', sequence: action.sequence },
            },
          ],
        }),
      );

      invariant(actionID !== undefined, 'the queue returns the action it wrote');

      return readTestAction(actions.writer, actionID);
    },
    readNewestSequence: async (thread: string) => {
      const [newest] = await readRecords(actions.context.log, {
        afterSequence: 0,
        thread,
        order: 'newest',
        limit: 1,
      });

      invariant(newest, 'the thread holds a record');

      return newest.record.sequence;
    },
  };
}

test('it gives the proposal of an allowed action that no rule now steers the frame of its call, so its answer joins a gap group', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const [called] = await writeRecords(ctx.context.log, [
    {
      kind: toolCalledCodec.kind,
      definitions: { snapshotHash: 'sha256:test' },
      thread: step.lease.workID,
      payload: toolCalledCodec.encode({
        callID: 'call-1',
        runID: 'run-1',
        toolUseID: 'toolu_1',
        tool: 'notes.post',
        model: 'claude-test-1',
        profile: 'chat-direct',
      }),
      decision: {
        outcome: 'allow',
        stage: 9,
        rule: { id: 'post-notes', revision: 1 },
        inputs: {
          toolList: ['notes.post'],
          context: 'task',
          definitionID: 'board-notes',
          sources: ['task'],
          turnMessageSequence: null,
        },
      },
      erasable: { input: { text: 'Boat is ready' }, destinations: [] },
    },
  ]);

  invariant(called, 'the call is recorded');

  const queued = await queueTestAction(ctx.context, {
    step,
    tool: 'notes.post',
    actionHash: 'sha256:post-1',
    arguments: { text: 'Boat is ready' },
    decision: { outcome: 'allow', stage: 9, rule: { id: 'post-notes', revision: 1 } },
    callSequence: called.sequence,
  });

  const action = await readTestAction(ctx.writer, queued.actionID);

  const verdict = await ctx.check({
    action,
    arguments: { text: 'Boat is ready' },
    proposalID: action.action_id,
    version: {},
  });

  invariant(verdict.kind === 'ask', 'no rule allows the call now');

  const proposed = actionProposedCodec.decode(
    buildActionProposalInput(verdict.proposal).record.payload ?? {},
  );

  expect({
    cause: proposed.cause,
    context: proposed.context,
    definitionID: proposed.definitionID,
    sources: proposed.sources,
    groupHash: proposed.groupHash,
  }).toStrictEqual({
    cause: 'no_rule',
    context: 'task',
    definitionID: 'board-notes',
    sources: ['task'],
    groupHash: expect.any(String),
  });
});

test('it denies an allowed variant call when a rule now denies that variant', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const [called] = await writeRecords(ctx.context.log, [
    {
      kind: toolCalledCodec.kind,
      definitions: { snapshotHash: 'sha256:test' },
      thread: step.lease.workID,
      payload: toolCalledCodec.encode({
        callID: 'call-1',
        runID: 'run-1',
        toolUseID: 'toolu_1',
        tool: 'jobs_start',
        model: 'claude-test-1',
        profile: 'chat-direct',
      }),
      decision: {
        outcome: 'allow',
        stage: 9,
        rule: { id: 'start-jobs', revision: 1 },
        inputs: {
          toolList: ['jobs_start'],
          context: 'task',
          definitionID: 'board-notes',
          sources: ['task'],
          turnMessageSequence: null,
        },
      },
      erasable: { input: { kind: 'risky', query: 'a' }, destinations: [] },
    },
  ]);

  invariant(called, 'the call is recorded');

  ctx.rules.push({
    id: 'deny-risky',
    revision: 1,
    rule: { id: 'deny-risky', outcome: 'deny', tools: ['jobs_start/risky'] },
  });

  const queued = await queueTestAction(ctx.context, {
    step,
    tool: 'jobs_start',
    actionHash: 'sha256:start-1',
    arguments: { kind: 'risky', query: 'a' },
    decision: { outcome: 'allow', stage: 9, rule: { id: 'start-jobs', revision: 1 } },
    callSequence: called.sequence,
  });

  const action = await readTestAction(ctx.writer, queued.actionID);

  const verdict = await ctx.check({
    action,
    arguments: { kind: 'risky', query: 'a' },
    proposalID: action.action_id,
    version: {},
  });

  expect(verdict).toStrictEqual({
    kind: 'deny',
    rule: { id: 'deny-risky', revision: 1 },
    message: 'rule deny-risky (r1)',
  });
});

test.each([
  {
    tool: 'notes.read',
    input: { board: 'harbour' },
    destinations: [],
    inputs: {},
    blocked: 'read',
    expected: ['read'],
  },
  {
    tool: 'device.preview',
    input: { device: 'desk' },
    destinations: [],
    inputs: {},
    blocked: 'read',
    expected: ['read'],
  },
  {
    tool: 'device.preview',
    input: { device: 'desk', save: true },
    destinations: [],
    inputs: {},
    blocked: 'write',
    expected: ['read', 'write'],
  },
  {
    tool: 'device.region',
    input: { device: 'desk', region: 'left', instance: 'clock' },
    destinations: [],
    inputs: {},
    blocked: 'write',
    expected: ['write'],
  },
  {
    tool: 'device.region',
    input: { device: 'desk', region: 'left', instance: 'weather' },
    destinations: [{ value: 'weather.test' }],
    inputs: { effects: ['note', 'read'] },
    blocked: 'fetch',
    expected: ['write', 'fetch'],
  },
  {
    tool: 'device.layout_restore',
    input: { device: 'desk', name: 'morning' },
    destinations: [{ value: 'weather.test' }],
    inputs: { effects: ['note', 'read'] },
    blocked: 'fetch',
    expected: ['write', 'fetch'],
  },
  {
    tool: 'widget.publish',
    input: { widget: 'weather' },
    destinations: [{ value: 'weather.test' }],
    inputs: { effects: ['note', 'read'] },
    blocked: 'fetch',
    expected: ['write', 'fetch'],
  },
] as const)('it checks current effects before running a previously approved $tool', async (row) => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  const [called] = await writeRecords(ctx.context.log, [
    {
      kind: toolCalledCodec.kind,
      definitions: { snapshotHash: 'sha256:test' },
      thread: step.lease.workID,
      payload: toolCalledCodec.encode({
        callID: 'call-1',
        runID: 'run-1',
        toolUseID: 'toolu_1',
        tool: row.tool,
        model: 'claude-test-1',
        profile: 'chat-direct',
      }),
      decision: {
        outcome: 'ask',
        stage: 9,
        rule: null,
        cause: 'no_rule',
        inputs: {
          toolList: [row.tool],
          ...row.inputs,
          context: 'task',
          definitionID: 'board-notes',
          sources: ['task'],
          turnMessageSequence: null,
        },
      },
      erasable: { input: row.input, destinations: [...row.destinations] },
    },
  ]);

  invariant(called, 'the call is recorded');

  const queued = await buildActionSeeder({ context: ctx.context }).inStepAction({
    step,
    tool: row.tool,
    callSequence: called.sequence,
    arguments: row.input,
  });

  const verdict = await ctx.check({
    action: queued,
    arguments: row.input,
    proposalID: queued.action_id,
    version: {},
  });

  invariant(verdict.kind === 'ask');

  expect(verdict.proposal.effects).toStrictEqual(row.expected);
  expect(verdict.proposal.destinations).toStrictEqual(row.destinations);

  ctx.rules.push(buildRuleEntry('new-denial', { outcome: 'deny', effects: [row.blocked] }));

  const calls: ApprovedCallRequest[] = [];

  await runInStepActions(ctx.context, step.lease, {
    checkAttempt: ctx.check,
    runCall: (request) => {
      calls.push(request);

      return Promise.resolve({
        status: 'done',
        resultSequence: called.sequence,
        result: {},
        images: [],
      });
    },
  });

  const action = await readTestAction(ctx.writer, queued.action_id);

  expect(calls).toStrictEqual([]);

  expect([action.status, action.reason, action.attempt_count]).toStrictEqual([
    'failed',
    'rule_denied',
    0,
  ]);
});

test.each([
  { runs_in_step: 1, runsInStep: true },
  { runs_in_step: 0, runsInStep: false },
] as const)(
  'it asks again about an action with runs_in_step $runs_in_step under runsInStep $runsInStep',
  async (row) => {
    const ctx = await setupTest();
    const step = await createTestStep(ctx.context);

    ctx.rules.push({
      id: 'ask-stop-sessions',
      revision: 1,
      rule: { id: 'ask-stop-sessions', outcome: 'ask', tools: ['coding.stop'] },
    });

    const args = { session: 'atc:cloud.3f9a1c2e.7c1d0e55', origin: 'started' };

    const action = await ctx.queueRunnerAction(step.lease.workID, {
      tool: 'coding.stop',
      args,
      sequence: await ctx.readNewestSequence(step.lease.workID),
    });

    const verdict = await ctx.check({
      action: { ...action, runs_in_step: row.runs_in_step },
      arguments: args,
      proposalID: action.action_id,
      version: {},
    });

    invariant(verdict.kind === 'ask', 'the stop asks under the ask rule');

    expect(verdict.proposal.runsInStep).toBe(row.runsInStep);
  },
);

test('it decides a runner action under its own tool with the task as caller, and asks under an ask rule with the record that caused it', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  ctx.rules.push(
    {
      id: 'allow-stop-destinations',
      revision: 1,
      rule: {
        id: 'allow-stop-destinations',
        outcome: 'allow',
        tools: ['coding.stop'],
        destinations: ['atc:*'],
      },
    },
    {
      id: 'ask-stop-sessions',
      revision: 1,
      rule: { id: 'ask-stop-sessions', outcome: 'ask', tools: ['coding.stop'] },
    },
  );

  const cause = await ctx.readNewestSequence(step.lease.workID);

  const action = await ctx.queueRunnerAction(step.lease.workID, {
    tool: 'coding.stop',
    args: { session: 'atc:cloud.3f9a1c2e.7c1d0e55', origin: 'started' },
    sequence: cause,
  });

  const verdict = await ctx.check({
    action,
    arguments: { session: 'atc:cloud.3f9a1c2e.7c1d0e55', origin: 'started' },
    proposalID: action.action_id,
    version: {},
  });

  invariant(verdict.kind === 'ask', 'the stop asks under the ask rule');

  const proposed = actionProposedCodec.decode(
    buildActionProposalInput(verdict.proposal).record.payload ?? {},
  );

  expect({
    cause: verdict.cause,
    destinations: verdict.destinations,
    parent: buildActionProposalInput(verdict.proposal).record.parent,
    tool: proposed.tool,
    callSequence: proposed.callSequence,
    proposedCause: proposed.cause,
  }).toStrictEqual({
    cause: 'ask_rule',
    destinations: ['atc:cloud.3f9a1c2e.7c1d0e55'],
    parent: cause,
    tool: 'coding.stop',
    callSequence: cause,
    proposedCause: 'ask_rule',
  });
});

test.each([
  [
    'the stop of a started session',
    'coding.stop',
    { session: 'atc:cloud.3f9a1c2e.1', origin: 'started' },
    ['atc:cloud.3f9a1c2e.1'],
  ],
  [
    'the spawn of a start',
    'coding.spawn',
    { name: 'Login fix', prompt: 'Fix the login test.' },
    [],
  ],
  [
    'a steer of a bound session',
    'coding.steer',
    { session: 'atc:cloud.3f9a1c2e.1', text: 'Check the cookie expiry.' },
    ['atc:cloud.3f9a1c2e.1'],
  ],
  [
    'a note to a bound session',
    'coding.message',
    { session: 'atc:cloud.3f9a1c2e.1', text: 'The cache fix landed.' },
    ['atc:cloud.3f9a1c2e.1'],
  ],
] as const)(
  'it lets %s go ahead under the starter rules',
  async (_label, tool, args, destinations) => {
    const ctx = await setupTest();
    const step = await createTestStep(ctx.context);

    ctx.rules.push(...readStarterRules());

    const action = await ctx.queueRunnerAction(step.lease.workID, {
      tool,
      args,
      sequence: await ctx.readNewestSequence(step.lease.workID),
    });

    const verdict = await ctx.check({
      action,
      arguments: parseJSONObject(JSON.stringify(args)),
      proposalID: action.action_id,
      version: {},
    });

    expect(verdict).toStrictEqual({
      kind: 'go',
      destinations: [...destinations],
    });
  },
);

test('it denies a runner steer under a send deny rule, even when the snapshot declares the tool that queues it', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  ctx.snapshotTools.set('coding.steer', codingDeclarations.steerCall);

  ctx.rules.push(...readStarterRules(), {
    id: 'deny-sends',
    revision: 1,
    rule: { id: 'deny-sends', outcome: 'deny', effects: ['send'] },
  });

  const cause = await ctx.readNewestSequence(step.lease.workID);

  const action = await ctx.queueRunnerAction(step.lease.workID, {
    tool: 'coding.steer',
    args: { session: 'atc:cloud.3f9a1c2e.1', text: 'Go on.' },
    sequence: cause,
  });

  const verdict = await ctx.check({
    action,
    arguments: { session: 'atc:cloud.3f9a1c2e.1', text: 'Go on.' },
    proposalID: action.action_id,
    version: {},
  });

  expect(verdict).toMatchObject({ kind: 'deny', rule: { id: 'deny-sends' } });
});

test('it holds a steer that a step queued at a destination that no allow rule covers', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  ctx.rules.push({
    id: 'allow-steers',
    revision: 1,
    rule: {
      id: 'allow-steers',
      outcome: 'allow',
      tools: ['coding.steer'],
      destinations: ['@known'],
    },
  });

  const action = await ctx.queueRunnerAction(step.lease.workID, {
    tool: 'coding.steer',
    args: { session: 'atc:cloud.3f9a1c2e.1', text: 'Check the cookie expiry.' },
    sequence: await ctx.readNewestSequence(step.lease.workID),
    stepKey: `${step.lease.workID}:2`,
  });

  const verdict = await ctx.check({
    action,
    arguments: { session: 'atc:cloud.3f9a1c2e.1', text: 'Check the cookie expiry.' },
    proposalID: action.action_id,
    version: {},
  });

  invariant(verdict.kind === 'ask', 'the steer asks');

  expect(
    actionProposedCodec.decode(buildActionProposalInput(verdict.proposal).record.payload ?? {})
      .cause,
  ).toBe('no_rule');
});

test('it lets a queued mail go to a destination that the definition of its job lists, without a new question', async () => {
  const ctx = await setupTest();

  ctx.taskDestinations.set('sha256:job-1', ['sam@example.org']);

  const verdict = await ctx.queueJobMail('sha256:job-1');

  expect(verdict).toMatchObject({ kind: 'go', destinations: ['sam@example.org'] });
});

test('it asks again about a queued mail to a destination that the definition of its job leaves out', async () => {
  const ctx = await setupTest();

  ctx.taskDestinations.set('sha256:job-1', ['kai@example.org']);

  const verdict = await ctx.queueJobMail('sha256:job-1');

  expect(verdict).toMatchObject({ kind: 'ask', cause: 'no_rule' });
});

test('it denies an attempt on the queued arguments, which an approval edited, when a rule denies them', async () => {
  const ctx = await setupTest();
  const step = await createTestStep(ctx.context);

  ctx.rules.push(
    {
      id: 'allow-sends',
      revision: 1,
      rule: { id: 'allow-sends', outcome: 'allow', effects: ['send'] },
    },
    {
      id: 'deny-banned',
      revision: 1,
      rule: {
        id: 'deny-banned',
        outcome: 'deny',
        tools: ['notes.post'],
        cel: 'args.topic == "banned"',
        note: 'No banned topics.',
      },
    },
  );

  const [called] = await writeRecords(ctx.context.log, [
    {
      kind: toolCalledCodec.kind,
      definitions: { snapshotHash: 'sha256:test' },
      thread: step.lease.workID,
      payload: toolCalledCodec.encode({
        callID: 'call-edited',
        runID: 'run-1',
        toolUseID: 'toolu_1',
        tool: 'notes.post',
        model: 'claude-test-1',
        profile: 'chat-direct',
      }),
      decision: {
        outcome: 'allow',
        stage: 9,
        rule: null,
        inputs: {
          toolList: ['notes.post'],
          context: 'task',
          definitionID: 'board-notes',
          sources: ['task'],
          turnMessageSequence: null,
        },
      },
      erasable: { input: { topic: 'fine', text: 'Hi' }, destinations: [] },
    },
  ]);

  invariant(called, 'the call is recorded');

  const queued = await queueTestAction(ctx.context, {
    step,
    tool: 'notes.post',
    actionHash: 'sha256:edited-1',
    arguments: { topic: 'banned', text: 'Hi' },
    decision: { outcome: 'allow', stage: 9, rule: null },
    callSequence: called.sequence,
  });

  const action = await readTestAction(ctx.writer, queued.actionID);

  const verdict = await ctx.check({
    action,
    arguments: { topic: 'banned', text: 'Hi' },
    proposalID: action.action_id,
    version: {},
  });

  expect(verdict).toStrictEqual({
    kind: 'deny',
    rule: { id: 'deny-banned', revision: 1 },
    message: 'rule deny-banned (r1)',
  });
});

test('it applies the pinned send declaration even when the tool shares a display name', async () => {
  const ctx = await setupTest('widget.publish');

  ctx.rules.push(buildRuleEntry('deny-send', { outcome: 'deny', effects: ['send'] }));

  const verdict = await ctx.queuePinnedCall({ pinHash: 'pin-2', definitionsHash: 'snapshot-2' });

  expect(verdict.kind).toBe('deny');
});

test('it lets a call run that its rule allowed, when its tool still has the pin and declaration it loaded', async () => {
  const ctx = await setupTest();
  const verdict = await ctx.queuePinnedCall({ pinHash: 'pin-2', definitionsHash: 'snapshot-2' });

  expect(verdict.kind).toBe('go');
});

test('it asks again for a call that its rule allowed, when its tool has another pin now', async () => {
  const ctx = await setupTest();
  const verdict = await ctx.queuePinnedCall({ pinHash: 'pin-1', definitionsHash: 'snapshot-2' });

  invariant(verdict.kind === 'ask', 'the changed tool asks');

  expect(verdict.cause).toBe('always_ask');
});

test.each([
  { title: 'another declaration', version: { pinHash: 'pin-2', definitionsHash: 'snapshot-1' } },
  { title: 'no declaration', version: { pinHash: 'pin-2', definitionsHash: null } },
])(
  'it lets a call run that its rule allowed, when its tool has $title but the same pin now',
  async (row) => {
    const ctx = await setupTest();
    const verdict = await ctx.queuePinnedCall(row.version);

    expect(verdict.kind).toBe('go');
  },
);

test('it lets a call run that its tool changed, when the owner answered a question about the changed tool', async () => {
  const ctx = await setupTest();

  const verdict = await ctx.queuePinnedCall(
    { pinHash: 'pin-1', definitionsHash: 'snapshot-1' },
    { pinHash: 'pin-2', definitionsHash: 'snapshot-2' },
  );

  expect(verdict.kind).toBe('go');
});

test('it asks again about a call that its owner approved, when its tool changed after the approval', async () => {
  const ctx = await setupTest();

  const verdict = await ctx.queuePinnedCall(
    { pinHash: 'pin-2', definitionsHash: 'snapshot-2' },
    { pinHash: 'pin-1', definitionsHash: 'snapshot-2' },
  );

  invariant(verdict.kind === 'ask', 'the changed tool asks');

  expect(verdict.version).toStrictEqual({ pinHash: 'pin-2', definitionsHash: 'snapshot-2' });
});

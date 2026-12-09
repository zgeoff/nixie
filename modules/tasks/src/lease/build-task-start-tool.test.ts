import { expect, mock, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { buildAllowingDecisionPoint } from '@heynixie/policy/test-utils';
import { deriveJSONSchema } from '@heynixie/tools/definition';
import { buildToolRegistry } from '@heynixie/tools/registry';
import type { RelatedMemoryLookup } from '@heynixie/tools/related';
import { runToolCall } from '@heynixie/tools/run';
import {
  buildMockToolCall,
  buildMockToolContext,
  buildStubActionQueue,
  testToolTextValues,
} from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildTaskRunnerRegistry } from '../runner/build-task-runner-registry';
import { defineRunnerStart } from '../runner/define-runner-start';
import { sandboxRunner } from '../runner/sandbox-runner';
import type { TaskRunnerDefinition } from '../runner/types';
import { buildStepRunID } from '../step/build-step-run-id';
import { claimTask } from '../task/projection/claim-task';
import { readStartedTaskIDs } from '../task/read-started-task-ids';
import { readTaskSetup } from '../task/read-task-setup';
import { buildMockTaskStartBounds } from '../test-utils/build-mock-task-start-bounds';
import { createTestConversationClaim } from '../test-utils/create-test-conversation-claim';
import { seedConversationStep } from '../test-utils/seed-conversation-step';
import { seedTask } from '../test-utils/seed-task';
import { startTestTasks } from '../test-utils/start-test-tasks';
import type { TasksTables } from '../types';
import { buildTaskStartTool } from './build-task-start-tool';

async function setupTest() {
  const tasks = await startTestTasks();

  const secondRunner: TaskRunnerDefinition = {
    ...sandboxRunner,
    key: 'atc',
    start: defineRunnerStart({
      schema: z.strictObject({ runner: z.literal('atc'), name: z.string(), brief: z.string() }),
      describeInput: () =>
        z.strictObject({ runner: z.literal('atc'), name: z.string(), brief: z.string() }),
      declaration: {
        effects: ['note'],
        destinations: [],
        amount: null,
        content: ['name', 'brief'],
        results: {},
      },
      storesBuiltOptions: false,
      plan: () => Promise.resolve({ status: 'refused', sentence: 'not planned in this test' }),
      encodeOptions: () => ({}),
    }),
  };

  return {
    ...tasks,
    db: tasks.writer.db.$extendTables<TasksTables>(),

    // the default sandbox runner and a second runner that a start can pick
    twoRunnersContext: {
      ...tasks.context,
      runners: buildTaskRunnerRegistry({
        definitions: [sandboxRunner, secondRunner],
        defaultRunner: sandboxRunner,
      }),
    },
  };
}

test('it starts a task with its name and brief, and tells the model how its report comes back', async () => {
  const ctx = await setupTest();

  const claim = await createTestConversationClaim(
    ctx.context,
    'Plan the vegetable beds for spring.',
  );

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'Robin' },
    buildMockTaskStartBounds(),
  );

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: { name: 'Garden plan', brief: 'Plan four raised beds for a spring sowing.' },
    }),
    buildMockToolContext({ run: { thread: 'conversation', stepRunID: buildStepRunID(claim) } }),
  );

  const task = await ctx.db
    .selectFrom('tasks')
    .select(['task_id', 'state', 'started_by'])
    .where('is_conversation', '=', 0)
    .executeTakeFirstOrThrow();

  const records = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['task.created', 'task_message'],
  });

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      taskID: task.task_id,
      name: 'Garden plan',
      note: 'The task starts on its brief now, and its report comes back to you as a task message. The task closes when its work ends; start a task with disposable set to false to keep it open.',
    },
  });

  expect(task).toStrictEqual({
    task_id: expect.toBeString(),
    state: 'ready',
    started_by: 'conversation',
  });

  expect(records.map((entry) => entry.record).slice(1)).toMatchObject([
    {
      kind: 'task.created',
      thread: task.task_id,
      payload: {
        taskID: task.task_id,
        isConversation: false,
        state: 'ready',
        startedBy: 'conversation',
        disposable: true,
      },
      erasable: { status: 'readable', fields: { name: 'Garden plan' } },
    },
    {
      kind: 'task_message',
      thread: task.task_id,
      payload: { from: 'conversation', to: task.task_id, kind: 'request', hop: 0, hopLimit: 20 },
      erasable: {
        status: 'readable',
        fields: { body: 'Plan four raised beds for a spring sowing.' },
      },
    },
  ]);
});

test('it adds the matching memory to the result of a start as related, from the name and the brief', async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Plan the beds.');

  const log = mock<RelatedMemoryLookup['log']>();

  const read = mock<(text: string) => Promise<{ shortID: string; text: string }[]>>(() =>
    Promise.resolve([{ shortID: 'k3m9q2xzab', text: 'The beds are raised' }]),
  );

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'the owner' },
    buildMockTaskStartBounds(),
    { relatedMemory: { read, timeoutMs: 1000, log } },
  );

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: { name: 'Garden plan', brief: 'Plan four beds.' },
    }),
    buildMockToolContext({ run: { thread: 'conversation', stepRunID: buildStepRunID(claim) } }),
  );

  expect(outcome).toMatchObject({
    status: 'ok',
    result: { related: [{ shortID: 'k3m9q2xzab', text: 'The beds are raised' }] },
  });

  expect(read.mock.calls).toStrictEqual([['Garden plan\nPlan four beds.']]);
});

test("it writes only the task's creation record and its brief for a start from the conversation with an unread message", async () => {
  const ctx = await setupTest();

  const claim = await createTestConversationClaim(
    ctx.context,
    'Plan the vegetable beds for spring.',
  );

  const before = await readRecords(ctx.context.log, { afterSequence: 0 });

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'Robin' },
    buildMockTaskStartBounds(),
  );

  await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: { name: 'Garden plan', brief: 'Plan four raised beds for a spring sowing.' },
    }),
    buildMockToolContext({ run: { thread: 'conversation', stepRunID: buildStepRunID(claim) } }),
  );

  const written = await readRecords(ctx.context.log, {
    afterSequence: before.at(-1)?.record.sequence ?? 0,
  });

  expect(written.map((entry) => entry.record.kind)).toStrictEqual(['task.created', 'task_message']);
});

test('it gives the started task a short ID', async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Track the parcel to Lyon.');

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'the owner' },
    buildMockTaskStartBounds(),
  );

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: { name: 'Parcel', brief: 'Track the parcel until it lands.' },
    }),
    buildMockToolContext({ run: { thread: 'conversation', stepRunID: buildStepRunID(claim) } }),
  );

  expect(outcome).toMatchObject({
    status: 'ok',
    result: { taskID: expect.stringMatching(/^[a-z0-9]{10}$/u) },
  });
});

test('it gives a repeated start of the same name in one step the task the first start made', async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Track the parcel to Lyon.');

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'the owner' },
    buildMockTaskStartBounds(),
  );

  const call = buildMockToolCall({
    tool: 'task.start',
    input: { name: 'Parcel', brief: 'Track the parcel until it lands.' },
  });

  const run = buildMockToolContext({
    run: { thread: 'conversation', stepRunID: buildStepRunID(claim) },
  });

  const first = await tool.run(call, run);
  const again = await tool.run(call, run);

  const started = await ctx.db
    .selectFrom('tasks')
    .select('task_id')
    .where('is_conversation', '=', 0)
    .execute();

  expect(again).toStrictEqual(first);
  expect(started).toHaveLength(1);
});

test('it gives two overlapping starts of the same name in one step one task', async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Track the parcel to Lyon.');

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'the owner' },
    buildMockTaskStartBounds(),
  );

  const call = buildMockToolCall({
    tool: 'task.start',
    input: { name: 'Parcel', brief: 'Track the parcel until it lands.' },
  });

  const run = buildMockToolContext({
    run: { thread: 'conversation', stepRunID: buildStepRunID(claim) },
  });

  const outcomes = await Promise.all([tool.run(call, run), tool.run(call, run)]);

  const started = await ctx.db
    .selectFrom('tasks')
    .select('task_id')
    .where('is_conversation', '=', 0)
    .execute();

  expect(outcomes[1]).toStrictEqual(outcomes[0]);
  expect(started).toHaveLength(1);
});

test('it starts a second task for another name in the same step', async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Track the parcel to Lyon.');

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'the owner' },
    buildMockTaskStartBounds(),
  );

  const run = buildMockToolContext({
    run: { thread: 'conversation', stepRunID: buildStepRunID(claim) },
  });

  await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: { name: 'Parcel', brief: 'Track the parcel until it lands.' },
    }),
    run,
  );

  await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: { name: 'Ferry', brief: 'Book the Saturday ferry.' },
    }),
    run,
  );

  const started = await ctx.db
    .selectFrom('tasks')
    .select('task_id')
    .where('is_conversation', '=', 0)
    .execute();

  expect(started).toHaveLength(2);
});

test('it starts nothing for a call from a step that lost its task', async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Track the parcel to Lyon.');

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'the owner' },
    buildMockTaskStartBounds(),
  );

  await ctx.db
    .updateTable('leases')
    .set({ generation: claim.lease.generation + 1 })
    .execute();

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: { name: 'Parcel', brief: 'Track the parcel until it lands.' },
    }),
    buildMockToolContext({ run: { thread: 'conversation', stepRunID: buildStepRunID(claim) } }),
  );

  const started = await ctx.db
    .selectFrom('tasks')
    .select('task_id')
    .where('is_conversation', '=', 0)
    .execute();

  expect(outcome).toStrictEqual({
    status: 'error',
    message: 'this call comes from a step that no longer holds its task, so nixie started nothing',
  });

  expect(started).toStrictEqual([]);
});

test('it refuses a task with a blank name', async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Track the parcel to Lyon.');

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'the owner' },
    buildMockTaskStartBounds(),
  );

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: { name: '  ', brief: 'Track the parcel until it lands.' },
    }),
    buildMockToolContext({ run: { thread: 'conversation', stepRunID: buildStepRunID(claim) } }),
  );

  expect(outcome).toStrictEqual({ status: 'error', message: 'a task needs a name' });
});

test('it refuses a task with a blank brief', async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Track the parcel to Lyon.');

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'the owner' },
    buildMockTaskStartBounds(),
  );

  const outcome = await tool.run(
    buildMockToolCall({ tool: 'task.start', input: { name: 'Parcel', brief: '   ' } }),
    buildMockToolContext({ run: { thread: 'conversation', stepRunID: buildStepRunID(claim) } }),
  );

  expect(outcome).toStrictEqual({ status: 'error', message: 'a task needs a brief' });
});

test('it shows the model each selectable model as an enum value, with its description', async () => {
  const ctx = await setupTest();

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'the owner' },
    buildMockTaskStartBounds({
      models: [
        { name: 'second-look', profile: 'router-b', description: 'Another family', missing: [] },
        { name: 'quick', profile: 'small-fast', description: 'Fast and cheap', missing: [] },
      ],
    }),
  );

  expect(deriveJSONSchema(tool.input, 'input')['properties']).toStrictEqual({
    runner: { type: 'string', const: 'sandbox', description: expect.any(String) },
    name: expect.toBeObject(),
    brief: expect.toBeObject(),
    model: {
      type: 'string',
      enum: ['second-look', 'quick'],
      description:
        'The model the task runs on. Leave it out for the usual one. second-look: Another family; quick: Fast and cheap',
    },
    persona: expect.toBeObject(),
    memory: expect.toBeObject(),
    log: expect.toBeObject(),
    tools: expect.toBeObject(),
    skills: expect.toBeObject(),
    report: expect.toBeObject(),
    reportShape: expect.toBeObject(),
    disposable: expect.toBeObject(),
    limits: expect.toBeObject(),
  });
});

test('it refuses a start whose report shape holds a keyword it cannot enforce, and starts nothing', async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Track the parcel to Lyon.');

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'the owner' },
    buildMockTaskStartBounds(),
  );

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: {
        name: 'Parcel',
        brief: 'Track the parcel until it lands.',
        reportShape: { properties: { code: { type: 'string', pattern: '^[a-z]+$' } } },
      },
    }),
    buildMockToolContext({ run: { thread: 'conversation', stepRunID: buildStepRunID(claim) } }),
  );

  const written = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['task.created'],
  });

  expect(outcome).toStrictEqual({
    status: 'error',
    message: expect.stringContaining('pattern'),
  });

  // only the conversation's own task exists
  expect(written.map((entry) => entry.record.thread)).toStrictEqual(['conversation']);
});

test('it starts a task with the report shape it is given, as its option', async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Track the parcel to Lyon.');

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'the owner' },
    buildMockTaskStartBounds(),
  );

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: {
        name: 'Parcel',
        brief: 'Track the parcel until it lands.',
        reportShape: { properties: { city: { type: 'string' } }, required: ['city'] },
      },
    }),
    buildMockToolContext({ run: { thread: 'conversation', stepRunID: buildStepRunID(claim) } }),
  );

  invariant(outcome.status === 'ok');

  const result = outcome.result;

  invariant(typeof result === 'object' && result !== null && 'taskID' in result);

  const taskID = result['taskID'];

  invariant(typeof taskID === 'string');

  const setup = await readTaskSetup(ctx.context, taskID);

  invariant(setup?.kind === 'started');

  expect(setup.options?.reportShape).toStrictEqual({
    type: 'object',
    properties: { city: { type: 'string' } },
    required: ['city'],
    additionalProperties: false,
  });
});

test('it shows the model no model choice when no model is selectable', async () => {
  const ctx = await setupTest();

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'the owner' },
    buildMockTaskStartBounds(),
  );

  expect(deriveJSONSchema(tool.input, 'input')['properties']).not.toContainKey('model');
});

test('it starts a stranger on a selectable model with the tools it asks for, and keeps the options', async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Check the plan with fresh eyes.');

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'the owner' },
    buildMockTaskStartBounds({
      models: [
        { name: 'second-look', profile: 'router-b', description: 'Another family', missing: [] },
      ],
    }),
  );

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: {
        name: 'Second look',
        brief: 'Find the weak points in the four-bed garden plan.',
        model: 'second-look',
        persona: 'none',
        memory: 'none',
        tools: ['web.fetch'],
        limits: { turns: 6, dollars: 0.5 },
      },
    }),
    buildMockToolContext({
      run: {
        thread: 'conversation',
        stepRunID: buildStepRunID(claim),
        tools: ['task.list', 'task.message', 'task.start', 'web.fetch', 'memory.recall'],
      },
    }),
  );

  invariant(outcome.status === 'ok');

  const taskID = outcome.result['taskID'];

  invariant(typeof taskID === 'string');

  const setup = await readTaskSetup(ctx.context, taskID);

  expect(setup).toStrictEqual({
    kind: 'started',
    runner: 'sandbox',
    startedBy: 'conversation',
    report: 'wake',
    options: {
      model: 'second-look',
      profile: 'router-b',
      persona: 'none',
      memory: 'none',
      log: 'own',
      tools: ['task.list', 'task.message', 'task.report', 'web.fetch'],
      report: 'wake',
      limits: { turns: 6, dollars: 0.5 },
    },
    limits: { turns: 6, dollars: 0.5 },
  });
});

test.each([
  [
    'a model that is not selectable',
    { model: 'opus-high' },
    'data/model must be equal to one of the allowed values',
  ],
  [
    'a model whose harness lacks what a task needs',
    { model: 'other-loop' },
    'other-loop runs on a harness that lacks turn-limit, call-usage, which a task needs, so nixie started nothing',
  ],
  [
    'a tool list wider than its starter holds',
    { tools: ['web.fetch', 'log.read'] },
    'a task gets only tools you hold, and you do not hold log.read, so nixie started nothing. ' +
      'This task can get task.list or mcp__nixie__task_list, task.message or ' +
      'mcp__nixie__task_message, task.start or mcp__nixie__task_start, web.fetch or ' +
      'mcp__nixie__web_fetch.',
  ],
  [
    'a memory read tool for a task that does not read memory',
    { tools: ['mcp__nixie__memory_recall'] },
    'a task gets memory.recall only with memory set to read, so nixie started nothing. ' +
      'This task can get task.list or mcp__nixie__task_list, task.message or ' +
      'mcp__nixie__task_message, task.start or mcp__nixie__task_start, web.fetch or ' +
      'mcp__nixie__web_fetch.',
  ],
  [
    'a memory write tool for a task that does not read memory',
    { tools: ['memory.remember'] },
    'a task gets memory.remember only with memory set to read, so nixie started nothing. ' +
      'This task can get task.list or mcp__nixie__task_list, task.message or ' +
      'mcp__nixie__task_message, task.start or mcp__nixie__task_start, web.fetch or ' +
      'mcp__nixie__web_fetch.',
  ],
  [
    'a turn limit above the max',
    { limits: { turns: 101 } },
    "a task's turns limit is at most 100, so nixie started nothing",
  ],
  [
    'a stranger that reads memory',
    { persona: 'none', memory: 'read' },
    'a task with persona none cannot read memory, so nixie started nothing',
  ],
  [
    'a skill tool named as a tool',
    { tools: ['skill.read'] },
    'a task gets skill.read with the skills you name in skills, never in tools, so nixie ' +
      'started nothing. This task can get ' +
      'task.list or mcp__nixie__task_list, task.message or mcp__nixie__task_message, ' +
      'task.start or mcp__nixie__task_start, web.fetch or mcp__nixie__web_fetch.',
  ],
])('it starts nothing for %s', async (_case, options, message) => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Check the plan with fresh eyes.');

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'the owner' },
    buildMockTaskStartBounds({
      models: [
        { name: 'second-look', profile: 'router-b', description: 'Another family', missing: [] },
        {
          name: 'other-loop',
          profile: 'loop-b',
          description: 'Another loop',
          missing: ['turn-limit', 'call-usage'],
        },
      ],
    }),
  );

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: { name: 'Second look', brief: 'Find the weak points in the plan.', ...options },
    }),
    buildMockToolContext({
      run: {
        thread: 'conversation',
        stepRunID: buildStepRunID(claim),
        tools: [
          'task.list',
          'task.message',
          'task.start',
          'web.fetch',
          'skill.read',
          'memory.recall',
          'memory.remember',
        ],
      },
    }),
  );

  const started = await ctx.db
    .selectFrom('tasks')
    .select('task_id')
    .where('is_conversation', '=', 0)
    .execute();

  expect(outcome).toStrictEqual({ status: 'error', message });
  expect(started).toStrictEqual([]);
});

test.each(['mcp__nixie__memory_recall', 'memory.recall'])(
  'it starts a task that reads memory with memory.recall for the tool name %s',
  async (name) => {
    const ctx = await setupTest();
    const claim = await createTestConversationClaim(ctx.context, 'Plan the beds from my notes.');

    const tool = buildTaskStartTool(
      ctx.context,
      { hopLimit: 20, ownerName: 'the owner' },
      buildMockTaskStartBounds(),
    );

    const outcome = await tool.run(
      buildMockToolCall({
        tool: 'task.start',
        input: {
          name: 'Bed notes',
          brief: 'Recall what the owner noted about the raised beds.',
          memory: 'read',
          tools: [name],
        },
      }),
      buildMockToolContext({
        run: {
          thread: 'conversation',
          stepRunID: buildStepRunID(claim),
          tools: ['task.list', 'task.message', 'task.start', 'memory.recall'],
        },
      }),
    );

    const started = await ctx.db
      .selectFrom('tasks')
      .select('task_id')
      .where('is_conversation', '=', 0)
      .execute();

    const setups = await Promise.all(
      started.map((task) => readTaskSetup(ctx.context, task.task_id)),
    );

    expect(outcome).toStrictEqual({
      status: 'ok',
      result: {
        taskID: expect.toBeString(),
        name: 'Bed notes',
        note: 'The task starts on its brief now, and its report comes back to you as a task message. The task closes when its work ends; start a task with disposable set to false to keep it open.',
      },
    });

    expect(
      setups.map((setup) => (setup?.kind === 'started' ? setup.options?.tools : null)),
    ).toStrictEqual([['task.list', 'task.message', 'task.report', 'memory.recall']]);
  },
);

test('it starts nothing that reads memory for a started task that does not', async () => {
  const ctx = await setupTest();
  const starter = await seedConversationStep(ctx.context);

  const taskID = await seedTask(ctx.context, {
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: {
      persona: 'default',
      memory: 'none',
      tools: ['task.list', 'task.message', 'task.start'],
    },
  });

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000, taskID });

  invariant(claim);

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'Robin' },
    buildMockTaskStartBounds(),
  );

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: {
        name: 'Recall',
        brief: 'Report back what the pinned memory says.',
        persona: 'default',
        memory: 'read',
      },
    }),
    buildMockToolContext({
      run: {
        thread: taskID,
        stepRunID: buildStepRunID(claim),
        tools: ['task.list', 'task.message', 'task.start'],
      },
    }),
  );

  const started = await ctx.db
    .selectFrom('tasks')
    .select('task_id')
    .where('started_by', '=', taskID)
    .execute();

  expect(outcome).toStrictEqual({
    status: 'error',
    message: 'you do not read memory, so a task you start cannot either, and nixie started nothing',
  });

  expect(started).toStrictEqual([]);
});

test('it starts nothing with the persona for a started task that runs with none', async () => {
  const ctx = await setupTest();
  const starter = await seedConversationStep(ctx.context);

  const taskID = await seedTask(ctx.context, {
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { persona: 'none', tools: ['task.list', 'task.message', 'task.start'] },
  });

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000, taskID });

  invariant(claim);

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'Robin' },
    buildMockTaskStartBounds(),
  );

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: {
        name: 'Voice',
        brief: 'Report back how nixie describes itself.',
        persona: 'default',
      },
    }),
    buildMockToolContext({
      run: {
        thread: taskID,
        stepRunID: buildStepRunID(claim),
        tools: ['task.list', 'task.message', 'task.start'],
      },
    }),
  );

  const started = await ctx.db
    .selectFrom('tasks')
    .select('task_id')
    .where('started_by', '=', taskID)
    .execute();

  expect(outcome).toStrictEqual({
    status: 'error',
    message:
      'you run with no persona, so a task you start cannot have one, and nixie started nothing',
  });

  expect(started).toStrictEqual([]);
});

test("it starts a task with a skill on the conversation's list, and keeps the skill in its options", async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Read the tide skill.');

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'Robin' },
    buildMockTaskStartBounds(),
    { readStarterSkills: () => Promise.resolve(['knot-tying', 'tide-tables']) },
  );

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: {
        name: 'Fresh reader',
        brief: 'Read the tide-tables skill and report what it tells you to do.',
        persona: 'none',
        memory: 'none',
        skills: ['tide-tables'],
      },
    }),
    buildMockToolContext({
      run: {
        thread: 'conversation',
        stepRunID: buildStepRunID(claim),
        tools: ['task.list', 'task.message', 'task.start', 'skill.read'],
      },
    }),
  );

  invariant(outcome.status === 'ok');

  const taskID = outcome.result['taskID'];

  invariant(typeof taskID === 'string');

  const setup = await readTaskSetup(ctx.context, taskID);

  expect(setup).toMatchObject({
    kind: 'started',
    options: { persona: 'none', memory: 'none', skills: ['tide-tables'] },
  });
});

test('it lets a started task pass a skill it holds on to a task it starts', async () => {
  const ctx = await setupTest();
  const starter = await seedConversationStep(ctx.context);

  const taskID = await seedTask(ctx.context, {
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: {
      persona: 'none',
      tools: ['task.list', 'task.message', 'task.start'],
      skills: ['tide-tables'],
    },
  });

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000, taskID });

  invariant(claim);

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'Robin' },
    buildMockTaskStartBounds(),
  );

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: {
        name: 'Second reader',
        brief: 'Read the skill and report.',
        skills: ['tide-tables'],
      },
    }),
    buildMockToolContext({
      run: {
        thread: taskID,
        stepRunID: buildStepRunID(claim),
        tools: ['task.list', 'task.message', 'task.start', 'skill.read'],
        skills: ['tide-tables'],
      },
    }),
  );

  invariant(outcome.status === 'ok');

  const childID = outcome.result['taskID'];

  invariant(typeof childID === 'string');

  const setup = await readTaskSetup(ctx.context, childID);

  expect(setup).toMatchObject({
    kind: 'started',
    startedBy: taskID,
    options: { skills: ['tide-tables'] },
  });
});

test('it refuses a skill that a started task does not hold to a task it starts, and starts nothing', async () => {
  const ctx = await setupTest();
  const starter = await seedConversationStep(ctx.context);

  const taskID = await seedTask(ctx.context, {
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: {
      persona: 'none',
      tools: ['task.list', 'task.message', 'task.start'],
      skills: ['tide-tables'],
    },
  });

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000, taskID });

  invariant(claim);

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'Robin' },
    buildMockTaskStartBounds(),
  );

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: { name: 'Second reader', brief: 'Read the skill and report.', skills: ['knot-tying'] },
    }),
    buildMockToolContext({
      run: {
        thread: taskID,
        stepRunID: buildStepRunID(claim),
        tools: ['task.list', 'task.message', 'task.start', 'skill.read'],
        skills: ['tide-tables'],
      },
    }),
  );

  const started = await Promise.all([
    readStartedTaskIDs(ctx.context, { end: 'open' }),
    readStartedTaskIDs(ctx.context, { end: 'ended' }),
  ]);

  expect(outcome).toStrictEqual({
    status: 'error',
    message:
      'a task gets only skills you hold, and you do not hold knot-tying, so nixie started nothing. A task can get the skills tide-tables.',
  });

  expect(started).toStrictEqual([[taskID], []]);
});

test('it tells the model that a task started with no report sends none', async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Tidy the seed list.');

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'Robin' },
    buildMockTaskStartBounds(),
  );

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: { name: 'Seed list', brief: 'Sort the seed list by sowing month.', report: 'none' },
    }),
    buildMockToolContext({ run: { thread: 'conversation', stepRunID: buildStepRunID(claim) } }),
  );

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      taskID: expect.toBeString(),
      name: 'Seed list',
      note: 'The task starts on its brief now, and it sends you no report. The task closes when its work ends; start a task with disposable set to false to keep it open.',
    },
  });
});

test('it starts a task that is kept open when the start sets disposable to false', async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Track the parcel to Lyon.');

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'the owner' },
    buildMockTaskStartBounds(),
  );

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: { name: 'Parcel', brief: 'Track the parcel.', disposable: false },
    }),
    buildMockToolContext({ run: { thread: 'conversation', stepRunID: buildStepRunID(claim) } }),
  );

  const records = await readRecords(ctx.context.log, {
    afterSequence: 0,
    kinds: ['task.created'],
  });

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      taskID: expect.toBeString(),
      name: 'Parcel',
      note: 'The task starts on its brief now, and its report comes back to you as a task message.',
    },
  });

  expect(records.map((entry) => entry.record.payload['disposable'])).toStrictEqual([
    undefined,
    false,
  ]);
});

test("it starts nothing with the conversation's log for a started task that does not hold it", async () => {
  const ctx = await setupTest();
  const starter = await seedConversationStep(ctx.context);

  const taskID = await seedTask(ctx.context, {
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { log: 'own', tools: ['task.list', 'task.message', 'task.start'] },
  });

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000, taskID });

  invariant(claim);

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'Robin' },
    buildMockTaskStartBounds(),
  );

  const outcome = await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: { name: 'Look back', brief: 'Read the conversation.', log: 'conversation' },
    }),
    buildMockToolContext({
      run: {
        thread: taskID,
        stepRunID: buildStepRunID(claim),
        tools: ['task.list', 'task.message', 'task.start'],
      },
    }),
  );

  const started = await ctx.db
    .selectFrom('tasks')
    .select('task_id')
    .where('started_by', '=', taskID)
    .execute();

  expect(outcome).toStrictEqual({
    status: 'error',
    message:
      "You can give a task the conversation's log only when you hold it yourself, and you do not.",
  });

  expect(started).toStrictEqual([]);
});

test("it starts a task with the conversation's log for a started task that holds it", async () => {
  const ctx = await setupTest();
  const starter = await seedConversationStep(ctx.context);

  const taskID = await seedTask(ctx.context, {
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { log: 'conversation', tools: ['task.list', 'task.message', 'task.start'] },
  });

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000, taskID });

  invariant(claim);

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'Robin' },
    buildMockTaskStartBounds(),
  );

  await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: { name: 'Look back', brief: 'Read the conversation.', log: 'conversation' },
    }),
    buildMockToolContext({
      run: {
        thread: taskID,
        stepRunID: buildStepRunID(claim),
        tools: ['task.list', 'task.message', 'task.start'],
      },
    }),
  );

  const started = await ctx.db
    .selectFrom('tasks')
    .select('task_id')
    .where('started_by', '=', taskID)
    .executeTakeFirstOrThrow();

  const setup = await readTaskSetup(ctx.context, started.task_id);

  invariant(setup?.kind === 'started');

  expect(setup.options?.log).toBe('conversation');
});

test("it starts a task with the conversation's log from the conversation", async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Keep notes from now on.');

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'Robin' },
    buildMockTaskStartBounds(),
  );

  await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: { name: 'Note taker', brief: 'Save what is worth keeping.', log: 'conversation' },
    }),
    buildMockToolContext({ run: { thread: 'conversation', stepRunID: buildStepRunID(claim) } }),
  );

  const task = await ctx.db
    .selectFrom('tasks')
    .select('task_id')
    .where('is_conversation', '=', 0)
    .executeTakeFirstOrThrow();

  const setup = await readTaskSetup(ctx.context, task.task_id);

  invariant(setup?.kind === 'started');

  expect(setup.options?.log).toBe('conversation');
});

test('it starts a task with the own log when the start sets none', async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Keep notes from now on.');

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'Robin' },
    buildMockTaskStartBounds(),
  );

  await tool.run(
    buildMockToolCall({
      tool: 'task.start',
      input: { name: 'Note taker', brief: 'Save what is worth keeping.' },
    }),
    buildMockToolContext({ run: { thread: 'conversation', stepRunID: buildStepRunID(claim) } }),
  );

  const task = await ctx.db
    .selectFrom('tasks')
    .select('task_id')
    .where('is_conversation', '=', 0)
    .executeTakeFirstOrThrow();

  const setup = await readTaskSetup(ctx.context, task.task_id);

  invariant(setup?.kind === 'started');

  expect(setup.options?.log).toBe('own');
});

test('it describes a task as work that needs its own context, without saying who asked for it', async () => {
  const ctx = await setupTest();

  const tool = buildTaskStartTool(
    ctx.context,
    { hopLimit: 20, ownerName: 'Robin' },
    buildMockTaskStartBounds(),
  );

  expect(tool.description).toStartWith(
    'Starts a new task that works on its own from a brief, and returns its ID. Its report comes back to you as a task message after this turn. Use it for work that needs its own context, can wait, or lasts beyond this turn,',
  );
});

test('it refuses a start with self notes through the public tool path, with the instruction to define the task', async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Tidy my self-notes weekly.');

  const registry = buildToolRegistry(
    [
      buildTaskStartTool(
        ctx.context,
        { hopLimit: 20, ownerName: 'the owner' },
        buildMockTaskStartBounds(),
      ),
    ],
    testToolTextValues,
  );

  const result = await runToolCall(
    {
      tool: 'task.start',
      input: {
        name: 'Tidy notes',
        brief: 'Merge the duplicate self-notes.',
        memory: 'self_notes',
      },
      toolUseID: null,
    },
    {
      runID: 'run-1',
      thread: 'conversation',
      logThread: 'conversation',
      stepRunID: buildStepRunID(claim),
      tools: ['task.start'],
      model: { model: 'test-model', profile: 'standard' },
    },
    {
      registry,
      decide: buildAllowingDecisionPoint(),
      log: ctx.context.log,
      definitions: () => ({ snapshotHash: 'sha256:test' }),
      queue: buildStubActionQueue().queue,
      queuedWaitMs: 10_000,
    },
  );

  const tasks = await ctx.db
    .selectFrom('tasks')
    .select('task_id')
    .where('is_conversation', '=', 0)
    .execute();

  expect(result).toMatchObject({
    isError: true,
    content: [
      {
        type: 'text',
        text: 'only a task definition grants self-note writes, so define the task with task.define and nixie started nothing',
      },
    ],
  });

  expect(tasks).toStrictEqual([]);
});

test('it starts a task with one copy of a skill that the start names twice, through the public tool path', async () => {
  const ctx = await setupTest();
  const claim = await createTestConversationClaim(ctx.context, 'Read the tide skill.');

  const registry = buildToolRegistry(
    [
      buildTaskStartTool(
        ctx.context,
        { hopLimit: 20, ownerName: 'Robin' },
        buildMockTaskStartBounds(),
        { readStarterSkills: () => Promise.resolve(['tide-tables']) },
      ),
    ],
    testToolTextValues,
  );

  const result = await runToolCall(
    {
      tool: 'task.start',
      input: {
        name: 'Fresh reader',
        brief: 'Read the tide-tables skill and report what it tells you to do.',
        skills: ['tide-tables', 'tide-tables'],
      },
      toolUseID: null,
    },
    {
      runID: 'run-1',
      thread: 'conversation',
      logThread: 'conversation',
      stepRunID: buildStepRunID(claim),
      tools: ['task.start'],
      model: { model: 'test-model', profile: 'standard' },
    },
    {
      registry,
      decide: buildAllowingDecisionPoint(),
      log: ctx.context.log,
      definitions: () => ({ snapshotHash: 'sha256:test' }),
      queue: buildStubActionQueue().queue,
      queuedWaitMs: 10_000,
    },
  );

  invariant(result.isError !== true, 'the start was planned');

  const [taskID] = await readStartedTaskIDs(ctx.context, { end: 'open' });

  invariant(taskID !== undefined);

  const setup = await readTaskSetup(ctx.context, taskID);

  expect(setup).toMatchObject({ kind: 'started', options: { skills: ['tide-tables'] } });
});

test("it advertises only the default runner's input, as a plain object with no oneOf anywhere at its root, beside a second startable runner", async () => {
  const ctx = await setupTest();

  const tool = buildTaskStartTool(
    ctx.twoRunnersContext,
    { hopLimit: 20, ownerName: 'the owner' },
    buildMockTaskStartBounds(),
  );

  const input = deriveJSONSchema(tool.input, 'input');

  expect(input).toMatchObject({
    type: 'object',
    properties: { runner: { type: 'string', const: 'sandbox' } },
  });

  expect(Object.keys(input)).not.toIncludeAnyMembers(['oneOf', 'anyOf', 'allOf', 'not']);
  expect(Object.keys(tool.variants?.declarations ?? {})).toStrictEqual(['sandbox']);
});

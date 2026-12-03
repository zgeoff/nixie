import { expect, test } from 'bun:test';
import { codingConfigSchema } from '@heynixie/coding';
import { readRecords } from '@heynixie/log/records';
import { readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import type { TaskRunnerDefinition } from '@heynixie/tasks/runner';
import {
  buildRunnerStartTool,
  buildStepRunID,
  buildTaskRunnerRegistry,
  buildTaskStartTool,
  conversationRunner,
  defineRunnerStart,
  sandboxRunner,
} from '@heynixie/tasks/runner';
import { readTaskSetup } from '@heynixie/tasks/task';
import {
  buildMockTaskStartBounds,
  buildTaskSeeder,
  startTestTasks,
} from '@heynixie/tasks/test-utils';
import { buildToolRegistry, findToolDeclaration } from '@heynixie/tools/registry';
import { runToolCall } from '@heynixie/tools/run';
import { testToolTextValues } from '@heynixie/tools/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createServerCoding } from '../coding/create-server-coding';
import { buildServerTaskRunners } from './build-server-task-runners';

function setupTest() {
  const coding = createServerCoding({
    config: {
      coding: codingConfigSchema.parse({
        atc: {
          url: 'https://atc.example.net',
          principal: 'service:nixie',
          token: 'deployment:atc_token',
          targets: [{ daemon: 'cloud', target: 'cloud' }],
          defaultTarget: 'cloud/cloud',
        },
      }),
      owner: { name: 'your human', pronouns: { they: 'they', their: 'their' } },
    },
    secrets: {
      resolveCredential: () => ({
        backend: 'file',
        group: 'connector_credentials',
        name: 'atc_token',
      }),
      readFileValue: () => 'atcs_token-value',
    },
    log: () => {},
    testGatewayURL: null,
  });

  return {
    coding: coding?.runner.definition ?? null,
    startTaskStart: async () => {
      const tasks = await startTestTasks();
      const step = await buildTaskSeeder({ context: tasks.context }).conversationStep();

      const watcher: TaskRunnerDefinition = {
        key: 'watcher',
        controls: ['pause', 'stop'],
        start: defineRunnerStart({
          schema: z.strictObject({
            runner: z.literal('watcher'),
            name: z.string(),
            brief: z.string(),
            target: z.string(),
          }),
          describeInput: () => ({
            type: 'object',
            properties: {
              runner: { type: 'string', const: 'watcher' },
              name: { type: 'string' },
              brief: { type: 'string' },
              target: { type: 'string' },
            },
            required: ['runner', 'name', 'brief', 'target'],
            additionalProperties: false,
          }),
          declaration: {
            effects: ['note'],
            destinations: [],
            amount: null,
            content: ['name', 'brief'],
            results: { taskID: 'owner_data', name: 'owner_data', note: 'owner_data' },
          },
          storesBuiltOptions: false,
          plan: (start) => {
            if (start.target === '') {
              return Promise.resolve({
                status: 'refused',
                sentence: 'a watcher needs a target, so nixie started nothing',
              });
            }

            return Promise.resolve({
              status: 'planned',
              actions: [],
              envelope: { report: 'next_turn', limits: { turns: 3, dollars: 1 } },
              options: { target: start.target },
            });
          },
          encodeOptions: (options) => options,
        }),
        fixedTasks: [],
        keepsSandboxes: false,
        meters: [],
        ended: null,
        listFields: null,
      };

      const context = {
        ...tasks.context,
        runners: buildTaskRunnerRegistry({
          definitions: [conversationRunner, sandboxRunner, watcher],
          defaultRunner: sandboxRunner,
        }),
      };

      const messaging = { hopLimit: 20, ownerName: 'the owner' };
      const tool = buildTaskStartTool(context, messaging, buildMockTaskStartBounds());

      const watcherTool = buildRunnerStartTool(context, messaging, buildMockTaskStartBounds(), {
        name: 'watcher.start',
        description: 'Starts a watcher.',
        runner: 'watcher',
      });

      const registry = buildToolRegistry([tool, watcherTool], testToolTextValues);

      return {
        tool,
        watcherTool,
        context,
        callStart: (
          input: Record<string, string>,
          rules: readonly { id: string; tools: string[] }[],
          toolName = input['runner'] === 'watcher' ? 'watcher.start' : 'task.start',
        ) =>
          runToolCall(
            {
              tool: toolName,
              input,
              toolUseID: null,
            },
            {
              runID: 'run-1',
              thread: 'conversation',
              logThread: 'conversation',
              tools: ['task.list', 'task.message', 'task.start', 'watcher.start', 'time.now'],
              stepRunID: buildStepRunID(step.claim),
              model: { model: 'model-a', profile: 'chat-direct' },
            },
            {
              registry,
              decide: readStarterDecisionPoint((name) => findToolDeclaration(registry, name), {
                extraRules: rules.map((rule) => ({
                  id: rule.id,
                  revision: 1,
                  rule: { id: rule.id, outcome: 'ask', tools: rule.tools },
                })),
              }),
              log: context.log,
              definitions: context.definitions,
              queue: {
                enqueue: () => Promise.reject(new Error('task.start runs direct')),
                readOpenRepeat: () => Promise.resolve(null),
                readOpenAsk: () => Promise.resolve(null),
                waitForOutcome: () => Promise.resolve(null),
              },
              queuedWaitMs: 1000,
            },
          ),
        readCreated: async () => {
          const entries = await readRecords(context.log, {
            afterSequence: 0,
            kinds: ['task.created'],
          });

          return entries
            .map((entry) => entry.record.payload)
            .filter((payload) => payload['startedBy'] !== undefined);
        },
        readProposals: () =>
          readRecords(context.log, { afterSequence: 0, kinds: ['policy.action_proposed'] }),
      };
    },
  };
}

test('it holds no coding runner when the deployment sets none', () => {
  const registry = buildServerTaskRunners({ coding: null, isCallsOn: false });

  expect(registry.startable.map((runner) => runner.key)).not.toContain('atc');
});

test('it adds the coding runner to the startable runners, behind the default one, which stays the sandbox runner', () => {
  const ctx = setupTest();
  const registry = buildServerTaskRunners({ coding: ctx.coding, isCallsOn: false });

  expect({
    keys: registry.startable.map((runner) => runner.key),
    defaultKey: registry.defaultRunner.key,
  }).toStrictEqual({ keys: ['sandbox', 'atc'], defaultKey: 'sandbox' });
});

test('it keeps the input of task.start to the default runner, with a second runner in its own tool', async () => {
  const base = setupTest();

  const ctx = await base.startTaskStart();

  expect([
    ctx.tool.input['oneOf'],
    Object.keys(ctx.tool.variants?.declarations ?? {}),
    ctx.watcherTool.name,
  ]).toStrictEqual([undefined, ['sandbox'], 'watcher.start']);
});

test('it starts the default runner for an input with no runner', async () => {
  const base = setupTest();

  const ctx = await base.startTaskStart();
  const result = await ctx.callStart({ name: 'Garden plan', brief: 'Plan the beds.' }, []);
  const [created] = await ctx.readCreated();

  expect(result.isError).toBeUndefined();

  expect(created).toStrictEqual(
    expect.objectContaining({ runner: 'sandbox', options: expect.toBeObject() }),
  );
});

test('it plans a second runner start with its own plan, and writes the envelope and the runner options with no options', async () => {
  const base = setupTest();

  const ctx = await base.startTaskStart();

  const result = await ctx.callStart(
    { runner: 'watcher', name: 'Night watch', brief: 'Watch the build.', target: 'main' },
    [],
  );

  const [created] = await ctx.readCreated();

  const taskID = created?.['taskID'];

  invariant(typeof taskID === 'string', 'the created record holds a task ID');

  expect(result.isError).toBeUndefined();

  expect(created).toStrictEqual(
    expect.objectContaining({
      runner: 'watcher',
      envelope: { report: 'next_turn', limits: { turns: 3, dollars: 1 } },
      runnerOptions: { target: 'main' },
    }),
  );

  expect(created).not.toHaveProperty('options');

  const setup = await readTaskSetup(ctx.context, taskID);

  expect(setup).toStrictEqual({
    kind: 'started',
    runner: 'watcher',
    startedBy: 'conversation',
    report: 'next_turn',
    limits: { turns: 3, dollars: 1 },
    options: null,
  });
});

test('it returns the sentence of the plan of a second runner as the error, and writes no task and no proposal', async () => {
  const base = setupTest();

  const ctx = await base.startTaskStart();

  const result = await ctx.callStart(
    { runner: 'watcher', name: 'Night watch', brief: 'Watch the build.', target: '' },
    [{ id: 'ask-watchers', tools: ['watcher.start'] }],
  );

  expect(result).toStrictEqual({
    content: [{ type: 'text', text: 'a watcher needs a target, so nixie started nothing' }],
    isError: true,
  });

  const created = await ctx.readCreated();
  const proposals = await ctx.readProposals();

  expect([created, proposals]).toStrictEqual([[], []]);
});

test('it asks about a start under a rule on the second variant only, and starts nothing until it is approved', async () => {
  const base = setupTest();

  const ctx = await base.startTaskStart();

  const rules = [{ id: 'ask-watchers', tools: ['watcher.start'] }];

  const watched = await ctx.callStart(
    { runner: 'watcher', name: 'Night watch', brief: 'Watch the build.', target: 'main' },
    rules,
  );

  const planned = await ctx.callStart({ name: 'Garden plan', brief: 'Plan the beds.' }, rules);
  const created = await ctx.readCreated();
  const proposals = await ctx.readProposals();

  expect(watched.content).toStrictEqual([
    { type: 'text', text: expect.stringContaining('Waiting for approval as') },
  ]);

  expect(planned.isError).toBeUndefined();
  expect(created.map((payload) => payload['runner'])).toStrictEqual(['sandbox']);
  expect(proposals.map((entry) => entry.record.payload['tool'])).toStrictEqual(['watcher.start']);
});

test('it refuses a sandbox start with no persona and memory read before the starter rule can ask, and writes no proposal', async () => {
  const base = setupTest();

  const ctx = await base.startTaskStart();

  const result = await ctx.callStart(
    { name: 'Garden plan', brief: 'Plan the beds.', persona: 'none', memory: 'read' },
    [],
  );

  expect(result).toStrictEqual({
    content: [
      {
        type: 'text',
        text: 'a task with persona none cannot read memory, so nixie started nothing',
      },
    ],
    isError: true,
  });

  const created = await ctx.readCreated();
  const proposals = await ctx.readProposals();

  expect([created, proposals]).toStrictEqual([[], []]);
});

test('it refuses a task.start input that holds the fields of another registered runner, and starts nothing', async () => {
  const base = setupTest();

  const ctx = await base.startTaskStart();

  const result = await ctx.callStart(
    { runner: 'watcher', name: 'Night watch', brief: 'Watch the build.', target: 'build' },
    [],
    'task.start',
  );

  expect(result.isError).toBe(true);

  const created = await ctx.readCreated();

  expect(created).toStrictEqual([]);
});

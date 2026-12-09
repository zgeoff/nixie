import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { parseJSONObject, readRecords } from '@heynixie/log/records';
import { readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import { createConversationTask } from '@heynixie/tasks/task';
import { waitForCondition } from '@heynixie/testing';
import { startToolEndpoint } from '@heynixie/tools/endpoint';
import { buildToolRegistry } from '@heynixie/tools/registry';
import type { ConnectionChoice } from '@heynixie/tools/run';
import {
  buildMockToolCall,
  buildMockToolContext,
  buildMockToolDefinition,
  testToolTextValues,
  withTestToolClient,
} from '@heynixie/tools/test-utils';
import { buildScheduleSource } from '@heynixie/triggers/schedule';
import { deliverTriggerBatch } from '@heynixie/triggers/source';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { readDefinitionVersion } from '../../task/read-definition-version';
import { buildTestDefineInput } from '../../test-utils/build-test-define-input';
import { startTestDefinitions } from '../../test-utils/start-test-definitions';
import { buildConnectionPins } from './build-connection-pins';
import { buildTaskDefineTool } from './build-task-define-tool';

interface PinFacts {
  readonly tools: readonly string[];
  readonly named: readonly string[] | null;
}

interface DefineChoice extends Omit<
  NonNullable<Parameters<typeof buildTestDefineInput>[0]>,
  'connections'
> {
  // the short IDs that task.define takes, which it turns into pins
  readonly connections?: readonly string[];
}

function setupTest() {
  const connectionInput = z.looseObject({ connection: z.string().exactOptional() });

  const usable = {
    'gmail.search': ['k3x9m2p7qa'],
    'drive.search': ['k3x9m2p7qa', 'p8d2v6n4rc'],
    'calendar.list_events': ['k3x9m2p7qa', 'p8d2v6n4rc'],
  };

  return {
    usable,
    pin: (facts: PinFacts) =>
      buildConnectionPins({ tools: facts.tools, named: facts.named ?? undefined, usable }),
    startPinnedJobs: async () => {
      const base = await startTestDefinitions();

      base.clock.advance(Date.parse('2027-03-08T00:00:00Z') - base.clock.now());

      const zone = { readZone: () => Promise.resolve('UTC') };

      // The accounts that the job's endpoint and the conversation see, as the server reads them: a
      // connection added or forgotten here is added or forgotten for both.
      const accounts: ConnectionChoice[] = [
        { connection: 'k3x9m2p7qa', label: 'Work', account: 'work@example.test' },
        { connection: 'p8d2v6n4rc', label: 'Home', account: 'home@example.test' },
      ];

      const define = buildTaskDefineTool({
        readDefinitions: () => base.context,
        connections: {
          readUsable: () =>
            Promise.resolve({ 'time.now': accounts.map((entry) => entry.connection) }),
        },
        ...zone,
      });

      const declaration = {
        effects: ['read' as const],
        destinations: [],
        amount: null,
        content: [],
        results: { text: 'owner_data' as const },
      };

      const registry = buildToolRegistry(
        [
          ...['task.list', 'task.message', 'task.report'].map((name) =>
            buildMockToolDefinition({ name, execution: 'direct', declaration }),
          ),
          buildMockToolDefinition({
            name: 'time.now',
            execution: 'direct',
            input: connectionInput,
            declaration,
          }),
        ],
        testToolTextValues,
      );

      const endpoint = await startToolEndpoint({
        logger: () => {},
        socketDir: join(base.root, '..', 'run-tools'),
        registry,
        decide: readStarterDecisionPoint(
          (tool) => registry.findTool(tool)?.definition.declaration ?? null,
        ),
        log: base.log,
        readConnectionScope: () => Promise.resolve({ heldBack: [], connections: [...accounts] }),
        definitions: () => ({ snapshotHash: 'sha256:test' }),
        queue: {
          enqueue: () => Promise.resolve({ status: 'queued', actionID: 'action-1' }),
          readRepeat: () => Promise.resolve(null),
          readOpenRepeat: () => Promise.resolve(null),
          readOpenAsk: () => Promise.resolve(null),
          waitForOutcome: () => Promise.resolve(null),
        },
      });

      onTestFinished(() => endpoint.stop());

      return {
        ...base,
        startConversation: () => createConversationTask(base.tasks),

        // The conversation connects a third account while it waits for an approval, or after the
        // job was defined.
        addAccount: (connection: string) => {
          accounts.push({ connection, label: 'New', account: 'new@example.test' });
        },
        forgetAccount: (connection: string) => {
          accounts.splice(
            accounts.findIndex((entry) => entry.connection === connection),
            1,
          );
        },

        // what the model passes task.define, after the endpoint resolved it for the decision point
        resolveDefine: (input: DefineChoice) => {
          const given = { ...buildTestDefineInput({ tools: ['time.now'] }), ...input };

          return define.resolveInput?.(parseJSONObject(JSON.stringify(given)), {
            run: buildMockToolContext().run,
          });
        },

        // what the endpoint does with a task.define: it resolves the call's connections, then runs
        // it
        runDefine: async (input: DefineChoice) => {
          const given = parseJSONObject(
            JSON.stringify({ ...buildTestDefineInput({ tools: ['time.now'] }), ...input }),
          );

          invariant(define.resolveInput, 'task.define resolves its connections');

          const resolved = await define.resolveInput(given, { run: buildMockToolContext().run });

          invariant(
            resolved.status === 'ok',
            'the define names connections the conversation may use',
          );

          const call = buildMockToolCall({ tool: 'task.define', input: resolved.input });

          return define.run(call, buildMockToolContext());
        },
        readFiredVersion: async () => {
          const [fired] = await readRecords(base.log, {
            afterSequence: 0,
            kinds: ['trigger.fired'],
          });

          const hash = z.string().parse(fired?.record.payload['definitionHash']);

          return readDefinitionVersion(base.writer.db, hash);
        },

        // The sandbox runner starts a definition's task run endpoint on the version's tools and
        // pins, and the guest offers the model what the endpoint lists.
        withRun: async <Result>(
          tools: readonly string[],
          connectionPins: Readonly<Record<string, readonly string[]>>,
          use: (client: Parameters<Parameters<typeof withTestToolClient>[1]>[0]) => Promise<Result>,
        ) => {
          const run = await endpoint.startRun({
            runID: `run-${crypto.randomUUID()}`,
            toolUseMetaKey: null,
            thread: 'run-fire',
            logThread: 'run-fire',
            tools: [...tools],
            connectionPins,
            model: { model: 'claude-test-errands', profile: 'errands' },
          });

          const step = run.startStep('step-fire');

          return withTestToolClient({ target: run.target, token: step.token }, use);
        },
        runFireAt: async (instant: string) => {
          const controller = new AbortController();

          const source = buildScheduleSource({
            db: base.writer.db,
            clock: base.clock,
            readZone: zone.readZone,
            readLastMessageAt: () => Promise.resolve(null),
          });

          onTestFinished(async () => {
            controller.abort();

            await source.stop();
          });

          await source.start({
            cursor: null,
            deliver: (batch) => deliverTriggerBatch(base.core, 'schedule', batch),
            reportHealth: () => {},
            signal: controller.signal,
          });

          await waitForCondition(() => base.clock.countPending() === 1);

          base.clock.advance(Date.parse(instant) - base.clock.now());

          await waitForCondition(async () => {
            const fired = await readRecords(base.log, {
              afterSequence: 0,
              kinds: ['trigger.fired'],
            });

            return fired.length === 1;
          });
        },
      };
    },
  };
}

test('it pins each listed connector tool to the named connections that hold its scopes', () => {
  const ctx = setupTest();

  const pins = ctx.pin({
    tools: ['gmail.search', 'drive.search', 'time.now'],
    named: ['k3x9m2p7qa', 'p8d2v6n4rc'],
  });

  expect(pins).toStrictEqual({
    status: 'pinned',
    pins: { 'gmail.search': ['k3x9m2p7qa'], 'drive.search': ['k3x9m2p7qa', 'p8d2v6n4rc'] },
  });
});

test('it never pins a tool to an account that lacks its scope', () => {
  const ctx = setupTest();
  const pins = ctx.pin({ tools: ['gmail.search', 'drive.search'], named: null });

  expect(pins).toStrictEqual({
    status: 'pinned',
    pins: { 'gmail.search': ['k3x9m2p7qa'], 'drive.search': ['k3x9m2p7qa', 'p8d2v6n4rc'] },
  });
});

test('it reads a tool listed by the name the model sees', () => {
  const ctx = setupTest();
  const pins = ctx.pin({ tools: ['mcp__nixie__gmail_search'], named: null });

  expect(pins).toStrictEqual({ status: 'pinned', pins: { 'gmail.search': ['k3x9m2p7qa'] } });
});

test('it refuses a connection that no listed tool can use', () => {
  const ctx = setupTest();
  const pins = ctx.pin({ tools: ['gmail.search'], named: ['p8d2v6n4rc'] });

  expect(pins).toStrictEqual({ status: 'refused', unusable: ['p8d2v6n4rc'] });
});

test('it pins nothing when the list holds no connector tool', () => {
  const ctx = setupTest();
  const pins = ctx.pin({ tools: ['time.now'], named: null });

  expect(pins).toStrictEqual({ status: 'pinned', pins: {} });
});

test('it pins each connector tool of a definition from chat to every connection the conversation may use when the call names none', async () => {
  const base = setupTest();

  const ctx = await base.startPinnedJobs();

  await ctx.seed();
  await ctx.startConversation();
  await ctx.runDefine({});
  await ctx.runFireAt('2027-03-12T08:01:00Z');

  const version = await ctx.readFiredVersion();

  expect(version?.connections).toStrictEqual({ 'time.now': ['k3x9m2p7qa', 'p8d2v6n4rc'] });
});

test('it pins a definition from chat to the connections the call named, and never to a later one', async () => {
  const base = setupTest();

  const ctx = await base.startPinnedJobs();

  await ctx.seed();
  await ctx.startConversation();
  await ctx.runDefine({ connections: ['k3x9m2p7qa'] });

  ctx.addAccount('z1z1z1z1z1');

  await ctx.runFireAt('2027-03-12T08:01:00Z');

  const version = await ctx.readFiredVersion();

  expect(version?.connections).toStrictEqual({ 'time.now': ['k3x9m2p7qa'] });
});

test('it never pins a job to an account that connects while the approval card is open', async () => {
  const base = setupTest();

  const ctx = await base.startPinnedJobs();

  await ctx.seed();
  await ctx.startConversation();

  const resolved = await ctx.resolveDefine({});

  ctx.addAccount('z1z1z1z1z1');

  const approved = resolved?.status === 'ok' ? resolved.input : {};

  await ctx.runDefine(approved);
  await ctx.runFireAt('2027-03-12T08:01:00Z');

  const version = await ctx.readFiredVersion();

  expect(version?.connections).toStrictEqual({ 'time.now': ['k3x9m2p7qa', 'p8d2v6n4rc'] });
});

test('it refuses a definition from chat that names a connection the conversation may not use before any approval, and stores none', async () => {
  const base = setupTest();

  const ctx = await base.startPinnedJobs();

  await ctx.seed();
  await ctx.startConversation();

  const refused = await ctx.resolveDefine({ connections: ['zzzzzzzzzz'] });
  const changed = await readRecords(ctx.log, { afterSequence: 0, kinds: ['definition.changed'] });

  expect([refused, changed]).toStrictEqual([
    {
      status: 'error',
      message: 'You cannot use zzzzzzzzzz, so the task cannot be pinned to it.',
    },
    [],
  ]);
});

test('it lists a pinned job run no connector tool once every connection its version pins is forgotten', async () => {
  const base = setupTest();

  const ctx = await base.startPinnedJobs();

  await ctx.seed();
  await ctx.startConversation();
  await ctx.runDefine({ connections: ['k3x9m2p7qa'] });
  await ctx.runFireAt('2027-03-12T08:01:00Z');

  const version = await ctx.readFiredVersion();

  invariant(version, 'the fired version is stored');

  ctx.forgetAccount('k3x9m2p7qa');

  const offered = await ctx.withRun(version.tools, version.connections, async (client) => {
    const found = await client.listTools();

    return found.tools.map((tool) => tool.name);
  });

  expect(offered).toStrictEqual(['task.list', 'task.message', 'task.report']);
});

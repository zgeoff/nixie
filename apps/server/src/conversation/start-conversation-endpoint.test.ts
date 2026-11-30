import { expect, mock, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import {
  buildTaskDefineTool,
  buildTasksDefinitionsTool,
  makeReadDefinitionRunPolicy,
  readDefinitionVersion,
} from '@heynixie/definitions';
import { githubAPIURL } from '@heynixie/definitions-repo-github/mocks';
import {
  buildTestDefineInput,
  seedTaskVersions,
  startTestDefinitions,
} from '@heynixie/definitions/test-utils';
import { startGmailTools } from '@heynixie/google/test-utils';
import { parseJSONObject, readRecords } from '@heynixie/log/records';
import { buildRelatedMemoryLookup } from '@heynixie/memory';
import {
  buildMockProvenance,
  buildStubEncoder,
  createMemoryItem,
  readItemShortID,
  startTestMemory,
} from '@heynixie/memory/test-utils';
import { network } from '@heynixie/mock-server';
import { actionProposedCodec } from '@heynixie/policy/action';
import type { Effect, PolicyCall, Rule } from '@heynixie/policy/rules';
import { makeDecisionPoint } from '@heynixie/policy/rules';
import { buildPolicyCall, readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import {
  buildReminderCancelTool,
  buildReminderSetTool,
  buildReminderSkipTool,
  buildReminderSnoozeTool,
  buildReminderUpdateTool,
  buildRemindersListTool,
} from '@heynixie/reminders';
import { buildReminderToolCall, startTestReminders } from '@heynixie/reminders/test-utils';
import { kagiAPIURL, kagiStore } from '@heynixie/search-kagi/mocks';
import { renderActionResult, renderSessionMessages } from '@heynixie/sessions/turn';
import { planSandboxStart, writeStepCommit } from '@heynixie/tasks/runner';
import { buildTasksRunsTool } from '@heynixie/tasks/runs';
import {
  claimTask,
  createConversationTask,
  readTaskDirectory,
  readUnlistedProfiles,
} from '@heynixie/tasks/task';
import {
  buildMockTaskStartBounds,
  seedConversationStep,
  writeTestTaskMessage,
} from '@heynixie/tasks/test-utils';
import { waitForCondition } from '@heynixie/testing';
import type { ToolDefinition, ToolRun } from '@heynixie/tools/definition';
import { startToolEndpoint } from '@heynixie/tools/endpoint';
import { buildToolRegistry } from '@heynixie/tools/registry';
import type { RelatedMemoryLookup } from '@heynixie/tools/related';
import type { ApprovedRun, ConnectionChoice, ToolCallOptions } from '@heynixie/tools/run';
import { runApprovedCall, runToolCall } from '@heynixie/tools/run';
import {
  buildMockToolCall,
  buildMockToolContext,
  buildMockToolDefinition,
  buildStubActionQueue,
  withTestToolClient,
} from '@heynixie/tools/test-utils';
import { buildScheduleSource } from '@heynixie/triggers/schedule';
import { deliverTriggerBatch } from '@heynixie/triggers/source';
import { HttpResponse, http } from 'msw';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createTestClient } from '../test-utils/create-test-client';
import { readHostLedger } from '../test-utils/read-host-ledger';
import { runHostCommand } from '../test-utils/run-host-command';
import { seedPaidBudgetSpend } from '../test-utils/seed-paid-budget-spend';
import { sendClientMessage } from '../test-utils/send-client-message';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

interface SetupConfig {
  readonly rules?: readonly Rule[];

  // the effects that the snapshot in force declares for task.define, which the decision point reads
  // before the declaration in code
  readonly snapshotEffects?: readonly Effect[];
}

interface DefineChoice extends Omit<
  NonNullable<Parameters<typeof buildTestDefineInput>[0]>,
  'connections'
> {
  // the short IDs that task.define takes, which it turns into pins
  readonly connections?: readonly string[];
}

function setupTest() {
  return {
    startNixie: () => startInProcessNixie(),
    startReminderRules: () => startTestReminders(),
    startReminderLookup: async () => {
      const memory = await startTestMemory({
        semanticSearch: {
          encoder: buildStubEncoder([['tomatoes', 'greenhouse'], ['piano']]),
          onError: mock<(error: unknown) => void>(),
        },
      });

      const reminders = await startTestReminders();

      const set = buildReminderSetTool({
        ...reminders.reminders,
        relatedMemory: buildRelatedMemoryLookup(
          () => memory.store,
          mock<RelatedMemoryLookup['log']>(),
        ),
      });

      const registry = buildToolRegistry([set]);

      const setTomatoes = {
        name: 'Tomatoes',
        note: 'Water the greenhouse tomatoes.',
        trigger: { at: '2027-03-10T08:00:00Z' },
      };

      return {
        memory,
        remember: async (text: string) => {
          const item = await createMemoryItem(memory.store, { text });

          return { ...item, shortID: await readItemShortID(memory.log, item.itemID) };
        },
        runSetTomatoes: async () => {
          await memory.store.waitForSemanticIndex();

          return set.run(
            buildReminderToolCall('reminder.set', setTomatoes),
            buildMockToolContext(),
          );
        },
        callSetTomatoes: async () => {
          await memory.store.waitForSemanticIndex();

          return runToolCall(
            { tool: 'reminder.set', input: setTomatoes, toolUseID: null },
            {
              runID: 'run-1',
              thread: 'conversation',
              logThread: 'conversation',
              tools: ['reminder.set'],
              model: { model: 'model-a', profile: 'chat-direct' },
            },
            {
              registry,
              decide: readStarterDecisionPoint(
                (tool) => registry.findTool(tool)?.definition.declaration ?? null,
              ),
              log: memory.log,
              definitions: () => ({ snapshotHash: 'sha256:test' }),
              queue: {
                enqueue: () => Promise.reject(new Error('reminder.set runs direct')),
                readOpenRepeat: () => Promise.resolve(null),
                readOpenAsk: () => Promise.resolve(null),
                waitForOutcome: () => Promise.resolve(null),
              },
              queuedWaitMs: 1000,
            },
          );
        },
        askSetTomatoes: async () => {
          await memory.store.waitForSemanticIndex();

          const run: ToolRun = {
            runID: 'run-1',
            thread: 'conversation',
            logThread: 'conversation',
            tools: ['reminder.set'],
            model: { model: 'model-a', profile: 'chat-direct' },
          };

          const options: ToolCallOptions = {
            registry,
            decide: readStarterDecisionPoint(
              (tool) => registry.findTool(tool)?.definition.declaration ?? null,
              {
                extraRules: [
                  {
                    id: 'ask-reminders',
                    revision: 2,
                    rule: { id: 'ask-reminders', outcome: 'ask', tools: ['reminder.set'] },
                  },
                ],
              },
            ),
            log: memory.log,
            definitions: () => ({ snapshotHash: 'sha256:test' }),
            queue: buildStubActionQueue().queue,
            queuedWaitMs: 1000,
          };

          await runToolCall(
            { tool: 'reminder.set', input: setTomatoes, toolUseID: null },
            run,
            options,
          );

          const entries = await readRecords(memory.log, { afterSequence: 0 });

          const proposed = entries.find((entry) => entry.record.kind === 'policy.action_proposed');

          invariant(proposed, 'the call asks');

          const proposal = actionProposedCodec.decode(proposed.record.payload);

          return {
            approve: () =>
              runApprovedCall(
                {
                  actionID: proposal.proposalID,
                  tool: 'reminder.set',
                  input: setTomatoes,
                  callSequence: proposal.callSequence,
                  actionHash: proposal.actionHash,
                },
                run,
                options,
              ),
          };
        },
        readApprovedRender: async (approved: ApprovedRun) => {
          invariant(approved.status === 'done', 'the approved call ran');

          const entries = await readRecords(memory.log, { afterSequence: 0 });

          const result = entries.find((entry) => entry.record.sequence === approved.resultSequence);

          invariant(result, 'the approved call wrote its result');

          return renderActionResult(result.record, {
            result: approved.result,
            images: approved.images,
          }).text;
        },
        readStoredText: async () => {
          const entries = await readRecords(memory.log, { afterSequence: 0 });

          return JSON.stringify(entries);
        },
      };
    },
    startSelfNoteDefine: async (config: SetupConfig = {}) => {
      const ctx = await startTestDefinitions();

      await ctx.seed();

      const tool = buildTaskDefineTool({
        readDefinitions: () => ctx.context,
        readZone: () => Promise.resolve('UTC'),
      });

      invariant(tool.prepare, 'task.define prepares its call');

      const prepare = tool.prepare;

      // an owner allow rule for every call of the schedule effect, which a plain define falls under
      const rules = [
        { id: 'allow-schedule', outcome: 'allow', effects: ['schedule'] } satisfies Rule,
        ...(config.rules ?? []),
      ];

      const snapshotEffects = config.snapshotEffects;

      const decide = makeDecisionPoint({
        findDeclaration: (name) => (name === 'task.define' ? tool.declaration : null),
        readInputs: () =>
          Promise.resolve({
            rules: rules.map((rule) => ({ id: rule.id, revision: 1, rule })),
            places: [],
            tools:
              snapshotEffects === undefined
                ? new Map()
                : new Map([['task.define', { ...tool.declaration, effects: snapshotEffects }]]),
          }),
        findTaskDestinations: () => [],
        readConsent: () => Promise.resolve(null),
      });

      return {
        ...ctx,
        tool,
        decideDefine: async (input: object) => {
          const json = parseJSONObject(JSON.stringify(input));

          const prepared = await prepare(json, buildMockToolContext());

          invariant('destinations' in prepared, 'the prepare reads no result of its own');

          const call: PolicyCall = {
            tool: 'task.define',
            toolList: ['task.define'],
            context: 'conversation',
            definitionID: null,
            args: json,
            destinations: [],
            sources: ['owner'],
            at: ctx.clock.now(),
            turnMessageSequence: null,
            onBehalfOf: [],
            snapshot: 'sha256:test',
            ...(prepared.effects === undefined ? {} : { effects: prepared.effects }),
          };

          return decide(call);
        },
      };
    },
    startTaskRuns: async () => {
      const definitionSchema = z.object({ definitionID: z.string() });
      const definitionsSchema = z.object({ definitions: z.array(definitionSchema) });

      const ctx = await startTestDefinitions();

      ctx.clock.advance(Date.parse('2027-03-08T00:00:00Z') - ctx.clock.now());

      const chatOptions = {
        readDefinitions: () => ctx.context,
        readZone: () => Promise.resolve('UTC'),
      };

      const define = buildTaskDefineTool(chatOptions);
      const list = buildTasksDefinitionsTool(chatOptions);

      const tasks = {
        ...ctx.tasks,
        readDefinitionVersion,
        readDefinitionRunPolicy: makeReadDefinitionRunPolicy({ turns: 25, dollars: 2 }),
      };

      const runs = buildTasksRunsTool(tasks, { directory: [] });

      const source = buildScheduleSource({
        db: ctx.writer.db,
        clock: ctx.clock,
        readZone: () => Promise.resolve('UTC'),
        readLastMessageAt: () => Promise.resolve(null),
      });

      return {
        ...ctx,
        tasks,
        runDefine: (input: object) => {
          const parsed = parseJSONObject(JSON.stringify(input));
          const call = buildMockToolCall({ tool: 'task.define', input: parsed });

          return define.run(call, buildMockToolContext());
        },
        readDefinitionIDs: async () => {
          const outcome = await list.run(
            buildMockToolCall({ tool: 'tasks.definitions' }),
            buildMockToolContext(),
          );

          invariant(outcome.status === 'ok');

          const listed = definitionsSchema.parse(outcome.result);

          return listed.definitions.map((entry) => entry.definitionID);
        },
        readRuns: () =>
          runs.run(
            buildMockToolCall({ tool: 'tasks.runs', input: {} }),
            buildMockToolContext({ run: { thread: 'conversation' } }),
          ),
        fireOnce: async (instant: string) => {
          const controller = new AbortController();

          onTestFinished(async () => {
            controller.abort();

            await source.stop();
          });

          await source.start({
            cursor: null,
            deliver: (batch) => deliverTriggerBatch(ctx.core, 'schedule', batch),
            reportHealth: () => {},
            signal: controller.signal,
          });

          await waitForCondition(() => ctx.clock.countPending() === 1);

          ctx.clock.advance(Date.parse(instant) - ctx.clock.now());

          await waitForCondition(async () => {
            const fired = await readRecords(ctx.log, {
              afterSequence: 0,
              kinds: ['trigger.fired'],
            });

            return fired.length === 1;
          });
        },
        waitForSettled: () =>
          waitForCondition(async () => {
            const found = await readRecords(ctx.log, {
              afterSequence: 0,
              kinds: ['definition.settled'],
            });

            return found.length === 1;
          }),
      };
    },
    startRunTools: async () => {
      const ctx = await startTestDefinitions();

      ctx.clock.advance(Date.parse('2027-03-08T00:00:00Z') - ctx.clock.now());

      const zone = { readZone: () => Promise.resolve('UTC') };
      const define = buildTaskDefineTool({ readDefinitions: () => ctx.context, ...zone });

      const registry = buildToolRegistry(
        ['tasks.list', 'task.message', 'task.report', 'time.now'].map((name) =>
          buildMockToolDefinition({
            name,
            execution: 'direct',
            declaration: {
              effects: ['read'],
              destinations: [],
              amount: null,
              content: [],
              results: { text: 'owner_data' },
            },
          }),
        ),
      );

      const endpoint = await startToolEndpoint({
        logger: () => {},
        socketDir: join(ctx.root, '..', 'run-tools'),
        registry,
        decide: readStarterDecisionPoint(
          (tool) => registry.findTool(tool)?.definition.declaration ?? null,
        ),
        log: ctx.log,
        definitions: () => ({ snapshotHash: 'sha256:test' }),
        queue: {
          enqueue: () => Promise.resolve({ status: 'queued', actionID: 'action-1' }),
          readOpenRepeat: () => Promise.resolve(null),
          readOpenAsk: () => Promise.resolve(null),
          waitForOutcome: () => Promise.resolve(null),
        },
      });

      onTestFinished(() => endpoint.stop());

      return {
        ...ctx,
        runDefine: (input: object) => {
          const call = buildMockToolCall({
            tool: 'task.define',
            input: parseJSONObject(JSON.stringify(input)),
          });

          return define.run(call, buildMockToolContext());
        },
        readFiredHash: async () => {
          const [fired] = await readRecords(ctx.log, {
            afterSequence: 0,
            kinds: ['trigger.fired'],
          });

          return z.string().parse(fired?.record.payload['definitionHash']);
        },
        readVersion: (hash: string) => readDefinitionVersion(ctx.writer.db, hash),

        // The sandbox runner starts a definition's task run endpoint on the version's tools, and the
        // guest offers the model what the endpoint lists.
        readRunTools: async (tools: readonly string[]) => {
          const run = await endpoint.startRun({
            runID: 'run-fire',
            toolUseMetaKey: null,
            thread: 'run-fire',
            logThread: 'run-fire',
            tools: [...tools],
            model: { model: 'claude-test-errands', profile: 'errands' },
          });

          const step = run.startStep('step-fire');

          return withTestToolClient({ target: run.target, token: step.token }, async (client) => {
            const listed = await client.listTools();

            return listed.tools.map((tool) => tool.name);
          });
        },
        runFireAt: async (instant: string) => {
          const controller = new AbortController();

          const source = buildScheduleSource({
            db: ctx.writer.db,
            clock: ctx.clock,
            readZone: zone.readZone,
            readLastMessageAt: () => Promise.resolve(null),
          });

          onTestFinished(async () => {
            controller.abort();

            await source.stop();
          });

          await source.start({
            cursor: null,
            deliver: (batch) => deliverTriggerBatch(ctx.core, 'schedule', batch),
            reportHealth: () => {},
            signal: controller.signal,
          });

          await waitForCondition(() => ctx.clock.countPending() === 1);

          ctx.clock.advance(Date.parse(instant) - ctx.clock.now());

          await waitForCondition(async () => {
            const fired = await readRecords(ctx.log, {
              afterSequence: 0,
              kinds: ['trigger.fired'],
            });

            return fired.length === 1;
          });
        },
      };
    },
    startPinnedJobs: async () => {
      const ctx = await startTestDefinitions();

      ctx.clock.advance(Date.parse('2027-03-08T00:00:00Z') - ctx.clock.now());

      const zone = { readZone: () => Promise.resolve('UTC') };

      const gmail = await startGmailTools();

      gmail.site.addConnection('p8d2v6n4rc', { isPolled: false });

      // The accounts that the job's endpoint and the connections of the conversation see, as the
      // server reads them: a connection added or forgotten here is added or forgotten on the fake
      // account too.
      const accounts: ConnectionChoice[] = [
        { connection: 'k3x9m2p7qa', label: 'Work', account: 'work@example.test' },
        { connection: 'p8d2v6n4rc', label: 'Home', account: 'home@example.test' },
      ];

      const readUsable = () =>
        Promise.resolve({
          'time.now': accounts.map((entry) => entry.connection),
          'gmail.search': accounts.map((entry) => entry.connection),
        });

      const define = buildTaskDefineTool({
        readDefinitions: () => ctx.context,
        connections: { readUsable },
        ...zone,
      });

      const standIn: ToolDefinition = buildMockToolDefinition({
        name: 'time.now',
        execution: 'direct',
        input: { properties: { connection: { type: 'string' } } },
        declaration: {
          effects: ['read'],
          destinations: [],
          amount: null,
          content: [],
          results: { text: 'owner_data' },
        },
      });

      const search = gmail.findAction('gmail.search').tool;

      const registry = buildToolRegistry([
        ...['tasks.list', 'task.message', 'task.report'].map((name) =>
          buildMockToolDefinition({
            name,
            execution: 'direct',
            declaration: {
              effects: ['read'],
              destinations: [],
              amount: null,
              content: [],
              results: { text: 'owner_data' },
            },
          }),
        ),
        standIn,
        search,
      ]);

      const endpoint = await startToolEndpoint({
        logger: () => {},
        socketDir: join(ctx.root, '..', 'run-tools'),
        registry,
        decide: readStarterDecisionPoint(
          (tool) => registry.findTool(tool)?.definition.declaration ?? null,
        ),
        log: ctx.log,
        readLiveConnections: () => Promise.resolve([...accounts]),
        definitions: () => ({ snapshotHash: 'sha256:test' }),
        queue: {
          enqueue: () => Promise.resolve({ status: 'queued', actionID: 'action-1' }),
          readOpenRepeat: () => Promise.resolve(null),
          readOpenAsk: () => Promise.resolve(null),
          waitForOutcome: () => Promise.resolve(null),
        },
      });

      onTestFinished(() => endpoint.stop());

      return {
        ...ctx,
        accounts,
        startConversation: () => createConversationTask(ctx.tasks),

        // The conversation connects a third account while it waits for an approval, or after the
        // job was defined.
        addAccount: (connection: string) => {
          accounts.push({ connection, label: 'New', account: 'new@example.test' });
          gmail.site.addConnection(connection, { isPolled: false });
        },
        forgetAccount: (connection: string) => {
          accounts.splice(
            accounts.findIndex((entry) => entry.connection === connection),
            1,
          );

          gmail.site.forget(`${connection}-id`);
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
          const [fired] = await readRecords(ctx.log, {
            afterSequence: 0,
            kinds: ['trigger.fired'],
          });

          const hash = z.string().parse(fired?.record.payload['definitionHash']);

          return readDefinitionVersion(ctx.writer.db, hash);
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
            db: ctx.writer.db,
            clock: ctx.clock,
            readZone: zone.readZone,
            readLastMessageAt: () => Promise.resolve(null),
          });

          onTestFinished(async () => {
            controller.abort();

            await source.stop();
          });

          await source.start({
            cursor: null,
            deliver: (batch) => deliverTriggerBatch(ctx.core, 'schedule', batch),
            reportHealth: () => {},
            signal: controller.signal,
          });

          await waitForCondition(() => ctx.clock.countPending() === 1);

          ctx.clock.advance(Date.parse(instant) - ctx.clock.now());

          await waitForCondition(async () => {
            const fired = await readRecords(ctx.log, {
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

test('it serves prompt_read to the conversation, which returns the built-in compaction prompt', async () => {
  const base = setupTest();

  const ctx = await base.startNixie();
  const api = await createTestClient(ctx);

  ctx.guest.addReplies(
    { toolUse: { name: 'prompt_read', input: { id: 'compaction' } } },
    { text: 'Read it.' },
  );

  await sendClientMessage(api.client, { text: 'Show me the compaction prompt.' }, 'Read it.');

  const read = ctx.toolResults.at(-1);

  invariant(read);

  const answer: unknown = JSON.parse(read.result);

  expect(read.name).toBe('prompt_read');

  expect(answer).toMatchObject({
    structuredContent: {
      id: 'compaction',
      parts: [
        { name: 'instruction', override: null },
        { name: 'safety', override: null },
      ],
      template: { text: '{{ parts.instruction }}\n{{ parts.safety }}', override: null },
    },
  });
});

test("it refuses the conversation's silent end on a turn that holds your message, and records the reply it then writes", async () => {
  const base = setupTest();

  const ctx = await base.startNixie();
  const api = await createTestClient(ctx);

  ctx.guest.addReplies(
    { toolUse: { name: 'turn.end_silently', input: {} } },
    { text: 'Yes, the ferry runs on Sunday.' },
  );

  const records = await sendClientMessage(
    api.client,
    { text: 'Does the ferry run on Sunday?' },
    'Yes, the ferry runs on Sunday.',
  );

  const refused = ctx.toolResults.at(-1);
  const ended = records.find((record) => record.kind === 'model.turn_ended');
  const result: unknown = JSON.parse(refused?.result ?? '{}');

  expect({ name: refused?.name, result }).toStrictEqual({
    name: 'turn.end_silently',
    result: {
      _meta: {
        'io.modelcontextprotocol/serverInfo': { name: 'nixie', version: expect.any(String) },
      },
      content: [{ type: 'text', text: 'this turn has a message from the owner, so reply' }],
      isError: true,
    },
  });

  expect(ended).toStrictEqual({
    context: { size: expect.any(Number), window: 200_000 },
    kind: 'model.turn_ended',
    recordedAt: expect.any(Date),
    sequence: expect.any(Number),
    thread: 'conversation',
  });
});

test('it refuses a prompt_write proposal whose template reads a path the prompt does not accept, and keeps no proposal', async () => {
  const nixie = await startInProcessNixie({
    extraDefinitions: [
      'export:',
      '  repository: harbour/definitions',
      `  api_url: ${githubAPIURL}`,
    ],
    extraSecrets: ['definitions_export_token: token-a'],
  });

  const api = await createTestClient(nixie);

  nixie.guest.addReplies(
    {
      toolUse: {
        name: 'prompt_write',
        input: {
          id: 'compaction',
          entry: { _template: '{{ parts.instruction }}\n{{ owner.birthday }}' },
          files: [],
          reason: 'Greet the owner on the day.',
        },
      },
    },
    { text: 'Refused.' },
  );

  await sendClientMessage(api.client, { text: 'Mention my birthday.' }, 'Refused.');

  const written = nixie.toolResults.at(-1);

  invariant(written);

  const answer: unknown = JSON.parse(written.result);

  const pending = await runHostCommand(nixie.configPath, ['prompt-pending']);

  expect(written.name).toBe('prompt_write');

  expect(answer).toMatchObject({
    isError: true,
    content: [
      {
        type: 'text',
        text: 'the override fails the definitions checks: nixie.yaml: the template of the compaction prompt reads {{ owner.birthday }}, which it does not accept; it accepts owner.name, owner.nameAtSentenceStart, summary.words, parts.instruction, parts.safety',
      },
    ],
  });

  expect(pending.stdout.trim()).toBe('[]');
});

test('it starts a task from the conversation, and lists it under the name the conversation gave', async () => {
  const base = setupTest();

  const ctx = await base.startNixie();
  const api = await createTestClient(ctx);

  ctx.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: { name: 'Garden plan', brief: 'Plan four raised beds for a spring sowing.' },
      },
    },
    { text: 'I passed this to the Garden plan task, where it is queued.' },
  );

  await sendClientMessage(
    api.client,
    { text: 'Plan the vegetable beds for spring.' },
    'I passed this to the Garden plan task, where it is queued.',
  );

  const started = ctx.toolResults.at(-1);

  invariant(started);

  const answer = z
    .object({ structuredContent: z.object({ taskID: z.string(), name: z.string() }) })
    .parse(JSON.parse(started.result));

  const listed = await api.client.tasks.list({});

  expect(listed.tasks.find((task) => task.taskID === answer.structuredContent.taskID)?.name).toBe(
    'Garden plan',
  );
});

test('it refuses a task start from the conversation that gives the task tasks.definitions', async () => {
  const base = setupTest();

  const ctx = await base.startNixie();
  const api = await createTestClient(ctx);

  ctx.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: {
          name: 'Chore check',
          brief: 'List the chores that run each week.',
          tools: ['tasks.definitions'],
        },
      },
    },
    { text: 'Refused.' },
  );

  await sendClientMessage(api.client, { text: 'Check the weekly chores.' }, 'Refused.');

  const refused = ctx.toolResults.at(-1);
  const result: unknown = JSON.parse(refused?.result ?? '{}');

  expect({ name: refused?.name, result }).toStrictEqual({
    name: 'task.start',
    result: {
      _meta: {
        'io.modelcontextprotocol/serverInfo': { name: 'nixie', version: expect.any(String) },
      },
      content: [
        {
          type: 'text',
          text: expect.stringMatching(
            /^only the conversation can use tasks\.definitions, so nixie started nothing\./u,
          ),
        },
      ],
      isError: true,
    },
  });

  expect(refused?.result).not.toInclude('tasks.definitions or mcp__nixie__tasks_definitions');
});

test("it lists the conversation's reminders to a started task that holds reminders.list", async () => {
  const base = setupTest();

  const ctx = await base.startNixie();
  const api = await createTestClient(ctx);

  ctx.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'reminder.set',
        input: {
          name: 'Water the ferns',
          note: 'Give the ferns a cup of water.',
          trigger: { at: '2099-01-01T09:00:00' },
        },
      },
    },
    {
      toolUse: {
        name: 'task.start',
        input: {
          name: 'Reminder check',
          brief: 'Read the reminders that wait.',
          tools: ['reminders.list'],
        },
      },
    },
    { text: 'Started.' },
  );

  ctx.guest.addKindReplies(
    'worker',
    { toolUse: { name: 'reminders.list', input: {} } },
    { text: 'Listed.' },
  );

  await sendClientMessage(api.client, { text: 'Remind me to water the ferns.' }, 'Started.');
  await waitForCondition(() => ctx.toolResults.some((result) => result.name === 'reminders.list'));

  const listed = ctx.toolResults.find((result) => result.name === 'reminders.list');

  expect(listed?.result).toInclude('Water the ferns');
  expect(listed?.result).not.toInclude('"isError":true');
});

test.each([
  'reminder.set',
  'reminder.update',
  'reminder.cancel',
  'reminder.snooze',
  'reminder.skip',
])('it refuses a task start from the conversation that gives the task %s', async (name) => {
  const base = setupTest();

  const ctx = await base.startNixie();
  const api = await createTestClient(ctx);

  ctx.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: { name: 'Fern care', brief: 'Look after the ferns.', tools: [name] },
      },
    },
    { text: 'Refused.' },
  );

  await sendClientMessage(api.client, { text: 'Look after the ferns.' }, 'Refused.');

  const refused = ctx.toolResults.at(-1);

  expect(refused?.result).toInclude(
    `only the conversation can use ${name}, so nixie started nothing.`,
  );
});

test('it holds a started task waiting with its message unread, and never fails it', async () => {
  const base = setupTest();

  const ctx = await base.startNixie();
  const api = await createTestClient(ctx);

  ctx.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: { name: 'Garden plan', brief: 'Plan four raised beds for a spring sowing.' },
      },
    },
    { text: 'Started.' },
  );

  await sendClientMessage(api.client, { text: 'Plan the vegetable beds for spring.' }, 'Started.');

  const listed = await api.client.tasks.list({});

  const garden = listed.tasks.find((task) => task.name === 'Garden plan');

  invariant(garden);

  ctx.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.message',
        input: { to: garden.taskID, kind: 'report', body: 'Use the north bed for beans.' },
      },
    },
    { text: 'Passed on.' },
  );

  await sendClientMessage(api.client, { text: 'Beans go in the north bed.' }, 'Passed on.');

  await waitForCondition(async () => {
    const page = await api.client.conversation.read({ thread: garden.taskID });

    return page.records.filter((record) => record.kind === 'task.step_committed').length >= 2;
  });

  const page = await api.client.conversation.read({ thread: garden.taskID });
  const after = await api.client.tasks.list({});

  expect(page.records.map((record) => record.kind)).not.toContain('task.step_errored');
  expect(after.tasks.find((task) => task.taskID === garden.taskID)?.state).toBe('waiting');
});

test('it closes a started task from the conversation with task.close, and shows the model no sandbox', async () => {
  const base = setupTest();

  const ctx = await base.startNixie();
  const api = await createTestClient(ctx);

  ctx.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: { name: 'Garden plan', brief: 'Plan four raised beds for a spring sowing.' },
      },
    },
    { text: 'Started.' },
  );

  await sendClientMessage(api.client, { text: 'Plan the vegetable beds for spring.' }, 'Started.');

  const listed = await api.client.tasks.list({});

  const garden = listed.tasks.find((task) => task.name === 'Garden plan');

  invariant(garden);

  await waitForCondition(async () => {
    const page = await api.client.conversation.read({ thread: garden.taskID });

    return page.records.some((record) => record.kind === 'task.step_committed');
  });

  ctx.guest.addKindReplies(
    'conversation',
    { toolUse: { name: 'task.close', input: { taskID: garden.taskID } } },
    { text: 'Closed it.', gate: () => held.promise },
  );

  const held = Promise.withResolvers<undefined>();

  const sent = sendClientMessage(
    api.client,
    { text: 'You can drop the garden plan.' },
    'Closed it.',
  );

  // The turn's token lists its tools only while the turn runs, so the reply holds it open.
  await waitForCondition(() => ctx.toolResults.some((result) => result.name === 'task.close'));

  const lastTurn = ctx.guest.received.findLast(
    (received) => received.owner === 'conversation' && received.frame.type === 'turn',
  );

  invariant(lastTurn);

  const tools = await ctx.readTools(lastTurn);

  held.resolve(undefined);

  await sent;

  const closeResult = ctx.toolResults.at(-1);

  invariant(closeResult);

  const answer = z
    .object({
      structuredContent: z.object({
        taskID: z.string(),
        name: z.string(),
        state: z.string(),
        wasClosed: z.boolean(),
      }),
    })
    .parse(JSON.parse(closeResult.result));

  const after = await api.client.tasks.read({ taskID: garden.taskID });
  const taskThread = await api.client.conversation.read({ thread: garden.taskID });
  const conversationThread = await api.client.conversation.read({ thread: 'conversation' });

  expect(answer.structuredContent).toStrictEqual({
    taskID: garden.taskID,
    name: 'Garden plan',
    state: 'closed',
    wasClosed: false,
  });

  expect(after).toMatchObject({ state: 'closed', closedBy: 'nixie' });

  expect(
    [
      closeResult.result,
      JSON.stringify(taskThread.records),
      JSON.stringify(conversationThread.records),
    ].join('\n'),
  ).not.toMatch(/sandbox/iu);

  const turns = ctx.guest.received.filter((received) => received.frame.type === 'turn');

  const shown = JSON.stringify({
    tools,
    turns: turns.map((received) =>
      received.frame.type === 'turn'
        ? { systemPrompt: received.frame.systemPrompt, input: received.frame.input }
        : null,
    ),
    results: ctx.toolResults,
  });

  const sandboxIDs = [
    ...new Set([
      ...ctx.guest.received.map((received) => received.sandboxID),
      ...ctx.guest.readSandboxIDs(),
    ]),
  ];

  expect(tools.map((tool) => z.object({ name: z.string() }).parse(tool).name)).toContain(
    'task.close',
  );

  expect(sandboxIDs.length).toBeGreaterThan(1);
  expect(sandboxIDs.filter((sandboxID) => shown.includes(sandboxID))).toStrictEqual([]);
});

test('it puts no task board in the turn after a task starts, and keeps the system prompt the same bytes between turns', async () => {
  const base = setupTest();

  const ctx = await base.startNixie();
  const api = await createTestClient(ctx);

  ctx.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: { name: 'Seed order', brief: 'Order the bean and pea seed for spring.' },
      },
    },
    { text: 'Started.' },
    { text: 'The seed order is under way.' },
  );

  await sendClientMessage(api.client, { text: 'Order the spring seed.' }, 'Started.');

  await sendClientMessage(
    api.client,
    { text: 'How is the seed coming along?' },
    'The seed order is under way.',
  );

  const [first, second] = ctx.guest.received.flatMap((received) =>
    received.owner === 'conversation' && received.frame.type === 'turn' ? [received.frame] : [],
  );

  invariant(first);
  invariant(second);

  expect(second.systemPrompt).toBe(first.systemPrompt);
  expect(second.systemPrompt).not.toInclude('Seed order');
  expect(JSON.stringify(second.input)).not.toInclude('Seed order');
});

test("it serves search to the conversation with the key from the secrets file, shows the model no cost, and keeps the search's cost on the call's record", async () => {
  const nixie = await startInProcessNixie({
    extraConfig: ['search:', '  credential: deployment:search', `  api_url: ${kagiAPIURL}`],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  await kagiStore.keys.create({ key: 'kagi-key-a' });

  await kagiStore.results.create({
    query: 'low tide today',
    url: 'https://tides.test/bondi',
    title: 'Bondi tide times',
    snippet: 'Low tide at 13:40.',
    time: '2026-11-06T21:00:00Z',
  });

  nixie.guest.addReplies(
    { toolUse: { name: 'search', input: { query: 'low tide today' } } },
    { text: 'Low tide is at 13:40.' },
  );

  const records = await sendClientMessage(
    api.client,
    { text: 'When is low tide at Bondi?' },
    'Low tide is at 13:40.',
  );

  const searched = nixie.toolResults.at(-1);

  invariant(searched);

  const answer: unknown = JSON.parse(searched.result);

  const hits = [
    {
      link: 'L1',
      title: 'Bondi tide times',
      url: 'https://tides.test/bondi',
      snippet: 'Low tide at 13:40.',
      date: '2026-11-06',
    },
  ];

  expect(answer).toStrictEqual({
    _meta: expect.any(Object),
    content: [
      {
        type: 'text',
        text: expect.stringMatching(
          /^<tool-result source="untrusted" fence="[0-9a-f]+">\n.*\n<\/tool-result fence="[0-9a-f]+">$/u,
        ),
      },
    ],
  });

  expect(records.find((record) => record.kind === 'tool_result')?.toolCall).toStrictEqual({
    callID: expect.any(String),
    runID: 'conversation',
    outcome: 'result',
    content: { result: { hits }, hidden: { costUSD: 0.012 } },
  });
});

test('it charges and records the one search price that the config sets, and the ledger row holds it', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: [
      'search:',
      '  credential: deployment:search',
      '  price_micros: 15000',
      `  api_url: ${kagiAPIURL}`,
    ],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  await kagiStore.keys.create({ key: 'kagi-key-a' });

  await kagiStore.results.create({
    query: 'low tide today',
    url: 'https://tides.test/bondi',
    title: 'Bondi tide times',
    snippet: 'Low tide at 13:40.',
    time: '2026-11-06T21:00:00Z',
  });

  nixie.guest.addReplies(
    { toolUse: { name: 'search', input: { query: 'low tide today' } } },
    { text: 'Low tide is at 13:40.' },
  );

  const records = await sendClientMessage(
    api.client,
    { text: 'When is low tide at Bondi?' },
    'Low tide is at 13:40.',
  );

  const result = records.find((record) => record.kind === 'tool_result');

  const day = await readHostLedger(nixie.configPath, 'search-day');

  expect(result?.toolCall).toMatchObject({ content: { hidden: { costUSD: 0.015 } } });
  expect(day.spentMicros).toBe(15_000);
});

test('it serves the image tools to the conversation when the config sets an images block', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: [
      'images:',
      '  default: main',
      '  profiles:',
      '    main:',
      '      provider: openai',
      '      model: model-a',
      '      credential: deployment:images',
      '      prices: { 1024x1024: 40000, 1536x1024: 60000, 1024x1536: 60000 }',
    ],
    extraSecrets: ['connector_credentials:', '  images: images-key-a'],
  });

  const api = await createTestClient(nixie);

  nixie.guest.addReplies(
    { toolUse: { name: 'image.list', input: {} } },
    { text: 'No pictures yet.' },
  );

  await sendClientMessage(api.client, { text: 'What pictures do we have?' }, 'No pictures yet.');

  const listed = nixie.toolResults.at(-1);

  invariant(listed);

  expect(JSON.parse(listed.result)).toMatchObject({
    structuredContent: { images: [], next: null },
  });
});

test('it keeps the search key out of every record, log event and sandbox', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: ['search:', '  credential: deployment:search', `  api_url: ${kagiAPIURL}`],
    extraSecrets: ['connector_credentials:', '  search: invented-search-key'],
  });

  const api = await createTestClient(nixie);

  await kagiStore.keys.create({ key: 'invented-search-key' });

  await kagiStore.results.create({
    query: 'ferry timetable',
    url: 'https://ferries.test/manly',
    title: 'Manly ferry',
    snippet: 'Every 30 minutes.',
  });

  nixie.guest.addReplies(
    { toolUse: { name: 'search', input: { query: 'ferry timetable' } } },
    { text: 'Every 30 minutes.' },
  );

  await sendClientMessage(api.client, { text: 'When is the next ferry?' }, 'Every 30 minutes.');

  nixie.signalStop();

  const exited = await nixie.waitForExit();
  const files = await nixie.readDataFiles();

  expect({
    records: JSON.stringify(exited.records).includes('invented-search-key'),
    toolResults: JSON.stringify(nixie.toolResults).includes('invented-search-key'),
    files: files
      .filter((file) => file.text.includes('invented-search-key'))
      .map((file) => file.name),
    logEvents: JSON.stringify(nixie.readLogEvents()).includes('invented-search-key'),
    sandboxFiles: nixie.guest.collectFilesWithText('invented-search-key'),
    sandboxFrames: JSON.stringify(nixie.guest.received).includes('invented-search-key'),
  }).toStrictEqual({
    records: false,
    toolResults: false,
    files: [],
    logEvents: false,
    sandboxFiles: [],
    sandboxFrames: false,
  });
});

test('it refuses the second search of a day under the cap of 1 the configuration sets', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: [
      'search:',
      '  daily_call_cap: 1',
      '  credential: deployment:search',
      `  api_url: ${kagiAPIURL}`,
    ],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  await kagiStore.keys.create({ key: 'kagi-key-a' });

  nixie.guest.addReplies(
    { toolUse: { name: 'search', input: { query: 'ferry timetable' } } },
    { toolUse: { name: 'search', input: { query: 'bus timetable' } } },
    { text: 'Searched twice.' },
  );

  await sendClientMessage(api.client, { text: 'How do I get to Manly?' }, 'Searched twice.');

  const refused = nixie.toolResults.at(-1);
  const result: unknown = JSON.parse(refused?.result ?? '{}');

  expect({ name: refused?.name, result }).toStrictEqual({
    name: 'search',
    result: {
      _meta: {
        'io.modelcontextprotocol/serverInfo': { name: 'nixie', version: expect.any(String) },
      },
      content: [
        {
          type: 'text',
          text: expect.stringMatching(
            /^the search cap of 1 calls a day is reached, and it resets at midnight Australia\/Sydney time, when \d{4}-\d{2}-\d{2} starts$/u,
          ),
        },
      ],
      isError: true,
    },
  });
});

test('it charges a search to its day and month budgets before Kagi sees it', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: ['search:', '  credential: deployment:search', `  api_url: ${kagiAPIURL}`],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  const seen: unknown[] = [];

  await kagiStore.keys.create({ key: 'kagi-key-a' });

  kagiStore.hooks.onRequest = async () => {
    const day = await readHostLedger(nixie.configPath, 'search-day');
    const month = await readHostLedger(nixie.configPath, 'search-month');

    seen.push({ day: day.spentMicros, month: month.spentMicros });
  };

  nixie.guest.addReplies(
    { toolUse: { name: 'search', input: { query: 'ferry timetable' } } },
    { text: 'Searched.' },
  );

  await sendClientMessage(api.client, { text: 'How do I get to Manly?' }, 'Searched.');

  const day = await readHostLedger(nixie.configPath, 'search-day');
  const month = await readHostLedger(nixie.configPath, 'search-month');

  expect(seen).toStrictEqual([{ day: 12_000, month: 12_000 }]);
  expect(day.spentMicros).toBe(12_000);
  expect(month.spentMicros).toBe(12_000);
});

test('it credits both charges of a search that Kagi fails', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: ['search:', '  credential: deployment:search', `  api_url: ${kagiAPIURL}`],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  nixie.guest.addReplies(
    { toolUse: { name: 'search', input: { query: 'ferry timetable' } } },
    { text: 'Failed.' },
  );

  await sendClientMessage(api.client, { text: 'How do I get to Manly?' }, 'Failed.');

  const day = await readHostLedger(nixie.configPath, 'search-day');
  const month = await readHostLedger(nixie.configPath, 'search-month');

  expect(kagiStore.requests.findMany()).toHaveLength(1);
  expect(day.spentMicros).toBe(0);
  expect(month.spentMicros).toBe(0);
  expect(day.charges).toHaveLength(1);
  expect(month.charges).toHaveLength(1);
});

test('it refuses a search whose day budget is full, with the budget notice, and Kagi sees nothing', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: ['search:', '  credential: deployment:search', `  api_url: ${kagiAPIURL}`],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
    beforeStart: (files) =>
      seedPaidBudgetSpend(files, {
        tool: 'search',
        budgetID: 'search-day',
        amountMicros: 5_000_000,
      }),
  });

  const api = await createTestClient(nixie);

  await kagiStore.keys.create({ key: 'kagi-key-a' });

  nixie.guest.addReplies(
    { toolUse: { name: 'search', input: { query: 'ferry timetable' } } },
    { text: 'Refused.' },
  );

  const records = await sendClientMessage(
    api.client,
    { text: 'How do I get to Manly?' },
    'Refused.',
  );

  const refused = nixie.toolResults.at(-1);
  const result: unknown = JSON.parse(refused?.result ?? '{}');

  const noticeMessage = records.findLast((record) => record.toolCall?.outcome !== undefined)
    ?.toolCall?.content?.['message'];

  expect(result).toMatchObject({
    content: [
      {
        type: 'text',
        text: 'budget reached: search-day. Resets at midnight.',
      },
    ],
    isError: true,
  });

  expect(noticeMessage).toBe('budget reached: search-day. Resets at midnight.');
  expect(kagiStore.requests.findMany()).toHaveLength(0);
});

test('it counts a search that Kagi fails against the daily cap, and refuses the next without a charge', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: [
      'search:',
      '  daily_call_cap: 1',
      '  credential: deployment:search',
      `  api_url: ${kagiAPIURL}`,
    ],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  nixie.guest.addReplies(
    { toolUse: { name: 'search', input: { query: 'ferry timetable' } } },
    { toolUse: { name: 'search', input: { query: 'bus timetable' } } },
    { text: 'Searched twice.' },
  );

  await sendClientMessage(api.client, { text: 'How do I get to Manly?' }, 'Searched twice.');

  const refused = nixie.toolResults.at(-1);

  const day = await readHostLedger(nixie.configPath, 'search-day');

  expect(refused?.result).toInclude('the search cap of 1 calls a day is reached');
  expect(kagiStore.requests.findMany()).toHaveLength(1);
  expect(day.charges).toHaveLength(1);
  expect(day.spentMicros).toBe(0);
});

test('it offers no search tool when the configuration names no search credential', async () => {
  const nixie = await startInProcessNixie();
  const api = await createTestClient(nixie);

  const gate = Promise.withResolvers<void>();

  nixie.guest.addReplies({ text: 'Hello.', gate: () => gate.promise });

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Hi.',
    thread: 'conversation',
  });

  await waitForCondition(() => nixie.guest.turns.length === 1);

  const [received] = nixie.guest.received;

  invariant(received);

  const names = await nixie.readToolNames(received);

  gate.resolve();

  expect(names).not.toContain('search');
});

test('it lets no registered tool run a call that no rule in force allows', async () => {
  const ctx = await startInProcessNixie({ hasStarterRules: false });
  const api = await createTestClient(ctx);

  const gate = Promise.withResolvers<void>();

  await ctx.waitForLogEvent('ready');

  ctx.guest.addReplies({ text: 'Hello.', gate: () => gate.promise });

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Hi.',
    thread: 'conversation',
  });

  await waitForCondition(() => ctx.guest.turns.length === 1);

  const [received] = ctx.guest.received;

  invariant(received);

  const names = await ctx.readToolNames(received);
  const answers = await Promise.all(names.map((name) => ctx.callTool(received, name, {})));

  gate.resolve();

  // A tool whose prepare hook refuses before the decision, such as a screenshot that cannot read the
  // window in front, never runs.
  const ran = answers.flatMap((answer, index) =>
    answer.includes('"isError":true') ||
    answer.includes('Waiting for approval') ||
    answer.includes('"structuredContent":{"refused":')
      ? []
      : [`${names[index] ?? '?'}: ${answer}`],
  );

  expect(
    answers.filter((answer) => answer.includes('Waiting for approval')).length,
  ).toBeGreaterThan(3);

  expect(ran).toStrictEqual([]);
});

test('it offers the conversation both task.start and coding.start when the configuration sets a coding runner', async () => {
  // the runner reads its sessions from the gateway as nixie starts; a refusal leaves the tools
  network.use(
    http.post('https://atc.example.test/rpc/*', () =>
      HttpResponse.json({ error: 'refused' }, { status: 500 }),
    ),
  );

  const nixie = await startInProcessNixie({
    extraConfig: [
      'coding:',
      '  atc:',
      '    url: https://atc.example.test',
      '    principal: service:nixie',
      '    token: deployment:atc_token',
      '    targets:',
      '      - { daemon: cloud, target: cloud }',
      '    defaultTarget: cloud/cloud',
    ],
    extraSecrets: ['connector_credentials:', '  atc_token: atcs_token-value'],
  });

  const api = await createTestClient(nixie);

  const gate = Promise.withResolvers<void>();

  nixie.guest.addReplies({ text: 'Hello.', gate: () => gate.promise });

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Hi.',
    thread: 'conversation',
  });

  await waitForCondition(() => nixie.guest.turns.length === 1);

  const [received] = nixie.guest.received;

  invariant(received);

  const names = await nixie.readToolNames(received);

  gate.resolve();

  expect(names).toIncludeAllMembers(['task.start', 'coding.start']);
});

test('it offers the conversation no coding.start when the configuration sets no coding runner', async () => {
  const nixie = await startInProcessNixie();
  const api = await createTestClient(nixie);

  const gate = Promise.withResolvers<void>();

  nixie.guest.addReplies({ text: 'Hello.', gate: () => gate.promise });

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Hi.',
    thread: 'conversation',
  });

  await waitForCondition(() => nixie.guest.turns.length === 1);

  const [received] = nixie.guest.received;

  invariant(received);

  const names = await nixie.readToolNames(received);

  gate.resolve();

  expect(names).toContain('task.start');
  expect(names).not.toContain('coding.start');
});

test('it makes the one attempt that the deployment allows at a search that Kagi fails', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: [
      'search:',
      '  credential: deployment:search',
      `  api_url: ${kagiAPIURL}`,
      'tools:',
      '  retry_attempts: 1',
    ],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  kagiStore.hooks.failWith = 503;

  nixie.guest.addReplies(
    { toolUse: { name: 'search', input: { query: 'ferry timetable' } } },
    { text: 'Failed.' },
  );

  await sendClientMessage(api.client, { text: 'How do I get to Manly?' }, 'Failed.');

  const searched = nixie.toolResults.at(-1);

  invariant(searched);

  expect(kagiStore.requests.findMany()).toHaveLength(1);

  expect(JSON.parse(searched.result)).toMatchObject({
    isError: true,
    content: [{ type: 'text', text: expect.stringContaining('"kind":"failed"') }],
  });
});

test('it tries a search again after a server error, up to the attempts that the deployment allows', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: [
      'search:',
      '  credential: deployment:search',
      `  api_url: ${kagiAPIURL}`,
      'tools:',
      '  retry_attempts: 2',
    ],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  kagiStore.hooks.failWith = 503;

  nixie.guest.addReplies(
    { toolUse: { name: 'search', input: { query: 'ferry timetable' } } },
    { text: 'Failed.' },
  );

  await sendClientMessage(api.client, { text: 'How do I get to Manly?' }, 'Failed.');

  expect(kagiStore.requests.findMany()).toHaveLength(2);
});

test('it stops trying a search again when the wait would pass the time budget that the deployment sets', async () => {
  const nixie = await startInProcessNixie({
    extraConfig: [
      'search:',
      '  credential: deployment:search',
      `  api_url: ${kagiAPIURL}`,
      'tools:',
      '  retry_attempts: 3',
      '  retry_budget_ms: 500',
    ],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  kagiStore.hooks.failWith = 503;

  nixie.guest.addReplies(
    { toolUse: { name: 'search', input: { query: 'ferry timetable' } } },
    { text: 'Failed.' },
  );

  await sendClientMessage(api.client, { text: 'How do I get to Manly?' }, 'Failed.');

  expect(kagiStore.requests.findMany()).toHaveLength(1);
});

test("it cuts Kagi's message to the length that the deployment sets", async () => {
  const nixie = await startInProcessNixie({
    extraConfig: [
      'search:',
      '  credential: deployment:search',
      `  api_url: ${kagiAPIURL}`,
      'tools:',
      '  error_detail_chars: 5',
    ],
    extraSecrets: ['connector_credentials:', '  search: kagi-key-a'],
  });

  const api = await createTestClient(nixie);

  nixie.guest.addReplies(
    { toolUse: { name: 'search', input: { query: 'ferry timetable' } } },
    { text: 'Refused.' },
  );

  await sendClientMessage(api.client, { text: 'How do I get to Manly?' }, 'Refused.');

  const searched = nixie.toolResults.at(-1);

  invariant(searched);

  expect(JSON.parse(searched.result)).toMatchObject({
    isError: true,
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          origin: 'provider',
          kind: 'refused',
          status: 401,
          detail: 'Unaut… [cut]',
        }),
      },
    ],
  });
});

test('it asks before a define that sets self notes applies, though an allow rule covers a plain define', async () => {
  const base = setupTest();

  const ctx = await base.startSelfNoteDefine();
  const plain = await ctx.decideDefine(buildTestDefineInput({}));
  const granting = await ctx.decideDefine(buildTestDefineInput({ memory: 'self_notes' }));

  expect([
    [plain.decision.outcome, plain.decision.cause],
    [granting.decision.outcome, granting.decision.cause],
  ]).toStrictEqual([
    ['allow', undefined],
    ['ask', 'always_ask'],
  ]);
});

test('it denies a define that sets self notes under a deny rule on an effect the snapshot declares for the tool', async () => {
  const base = setupTest();

  const ctx = await base.startSelfNoteDefine({
    rules: [{ id: 'deny-send', outcome: 'deny', effects: ['send'] }],
    snapshotEffects: ['schedule', 'send'],
  });

  const granting = await ctx.decideDefine(buildTestDefineInput({ memory: 'self_notes' }));

  expect([granting.decision.outcome, granting.decision.stage]).toStrictEqual(['deny', 3]);
});

test('it denies a define that sets self notes under a deny rule on schedule', async () => {
  const base = setupTest();

  const ctx = await base.startSelfNoteDefine({
    rules: [{ id: 'deny-schedule', outcome: 'deny', effects: ['schedule'] }],
  });

  const granting = await ctx.decideDefine(buildTestDefineInput({ memory: 'self_notes' }));

  expect([granting.decision.outcome, granting.decision.stage]).toStrictEqual(['deny', 3]);
});

test('it sets a reminder and returns the active memory item that its text matches', async () => {
  const base = setupTest();

  const ctx = await base.startReminderLookup();
  const tomatoes = await ctx.remember('The tomatoes live in the greenhouse');

  await ctx.remember('The piano is tuned in spring');

  const outcome = await ctx.runSetTomatoes();

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      reminder: expect.stringMatching(/^[0-9a-z]{10}$/u),
      rendered: 'once on Wed 10 Mar at 08:00',
      next: ['2027-03-10T08:00:00+00:00'],
      related: [{ shortID: tomatoes.shortID, text: 'The tomatoes live in the greenhouse' }],
    },
    record: {
      reminder: expect.stringMatching(/^[0-9a-z]{10}$/u),
      rendered: 'once on Wed 10 Mar at 08:00',
      next: ['2027-03-10T08:00:00+00:00'],
    },
  });
});

test('it sets a reminder with no related field when no memory item matches', async () => {
  const base = setupTest();

  const ctx = await base.startReminderLookup();

  await ctx.remember('The piano is tuned in spring');

  const outcome = await ctx.runSetTomatoes();

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      reminder: expect.stringMatching(/^[0-9a-z]{10}$/u),
      rendered: 'once on Wed 10 Mar at 08:00',
      next: ['2027-03-10T08:00:00+00:00'],
    },
  });
});

test('it sets a reminder with no related field when the only match is retired', async () => {
  const base = setupTest();

  const ctx = await base.startReminderLookup();
  const tomatoes = await ctx.remember('The tomatoes live in the greenhouse');

  await ctx.memory.store.retire({ target: tomatoes, provenance: buildMockProvenance() });

  const outcome = await ctx.runSetTomatoes();

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      reminder: expect.stringMatching(/^[0-9a-z]{10}$/u),
      rendered: 'once on Wed 10 Mar at 08:00',
      next: ['2027-03-10T08:00:00+00:00'],
    },
  });
});

test('it keeps the text of a related item out of the stored result, so a forget leaves no copy', async () => {
  const base = setupTest();

  const ctx = await base.startReminderLookup();
  const tomatoes = await ctx.remember('The tomatoes live in the greenhouse');

  await ctx.callSetTomatoes();
  await ctx.memory.store.forget({ target: tomatoes, provenance: buildMockProvenance() });
  await ctx.memory.store.finishForgets([tomatoes.itemID]);

  const stored = await ctx.readStoredText();

  expect(stored).not.toContain('The tomatoes live in the greenhouse');
});

test('it renders the result of an approved reminder with no trace of a related item forgotten before the render', async () => {
  const base = setupTest();

  const ctx = await base.startReminderLookup();
  const tomatoes = await ctx.remember('The tomatoes live in the greenhouse');
  const asked = await ctx.askSetTomatoes();
  const approved = await asked.approve();

  await ctx.memory.store.forget({ target: tomatoes, provenance: buildMockProvenance() });

  const rendered = await ctx.readApprovedRender(approved);

  expect(rendered).not.toContain('The tomatoes live in the greenhouse');
});

test('it lists the ended run of a one-off after its definition left the definitions list, with its name and the source one-off', async () => {
  const base = setupTest();

  const ctx = await base.startTaskRuns();

  await ctx.seed();

  await ctx.runDefine({
    name: 'Book the dentist',
    brief: 'Book the dentist.',
    trigger: { at: '2027-03-12T08:00:00Z' },
  });

  const before = await ctx.readDefinitionIDs();

  await ctx.fireOnce('2027-03-12T08:01:00Z');
  await ctx.waitForSettled();

  const claim = await claimTask(ctx.tasks, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim, 'the fire is ready to claim');

  await writeStepCommit(ctx.tasks, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    run: { activity: 'worked', report: { summary: 'Booked the dentist for Tuesday.' } },
  });

  const after = await ctx.readDefinitionIDs();
  const listed = await ctx.readRuns();

  expect({ before, after, listed }).toStrictEqual({
    before: ['book-the-dentist'],
    after: [],
    listed: {
      status: 'ok',
      result: {
        runs: [
          {
            run: expect.toBeString(),
            task: claim.lease.workID,
            name: 'Book the dentist',
            source: 'one-off',
            startedAt: expect.toBeString(),
            endedAt: expect.toBeString(),
            outcome: 'done',
            report: 'Booked the dentist for Tuesday.',
            isReportClipped: false,
          },
        ],
        nextCursor: null,
      },
    },
  });
});

test('it names the task of a one-off from chat for a label once the task run ended and the definition left force', async () => {
  const base = setupTest();

  const ctx = await base.startTaskRuns();

  await ctx.seed();

  await ctx.runDefine({
    name: 'Book the dentist',
    brief: 'Book the dentist.',
    trigger: { at: '2027-03-12T08:00:00Z' },
  });

  await ctx.fireOnce('2027-03-12T08:01:00Z');
  await ctx.waitForSettled();

  const claim = await claimTask(ctx.tasks, { holder: 'runner-a', leaseMs: 60_000 });

  invariant(claim, 'the fire is ready to claim');

  await seedConversationStep(ctx.tasks);

  const messaging = await readTaskDirectory(ctx.tasks, {
    directory: [
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks with the owner.',
        wakeable: true,
        speaker: 'conversation',
      },
    ],
    unlisted: [],
    hopLimit: 20,
    ownerName: 'Robin',
    agentName: null,
  });

  const sent = await writeTestTaskMessage(ctx.tasks, messaging, {
    from: claim.lease.workID,
    to: 'conversation',
    kind: 'report',
    body: 'Booked the dentist for Tuesday.',
    replyTo: null,
    onBehalfOf: [],
    wake: true,
  });

  invariant(sent.status === 'sent', 'the report was sent');

  await writeStepCommit(ctx.tasks, claim, {
    next: 'wait',
    records: [],
    acknowledged: [],
    run: { activity: 'worked', report: { summary: 'Booked the dentist for Tuesday.' } },
  });

  const unlisted = await readUnlistedProfiles(ctx.tasks, messaging.directory);
  const inbox = await readRecords(ctx.log, { afterSequence: 0, kinds: ['task_message'] });

  const rendered = renderSessionMessages(
    inbox.map((entry) => entry.record),
    { defaultZone: 'UTC', now: new Date(ctx.clock.now()) },
    { messaging: { ...messaging, unlisted }, wake: { hop: 0, cause: { kind: 'owner' } } },
  );

  expect(rendered).toInclude(
    `from="nixie (task: Book the dentist (${claim.lease.workID}))" kind="report"`,
  );
});

test.each([
  ['the tools it lists as nixie names them', ['tasks.list', 'time.now']],
  [
    'the tools it lists as the tool list shows them',
    ['mcp__nixie__tasks_list', 'mcp__nixie__time_now'],
  ],
  ['the base tools beside the one tool it lists', ['mcp__nixie__time_now']],
])('it offers the scheduled task run of a definition from chat %s', async (_form, tools) => {
  const base = setupTest();

  const ctx = await base.startRunTools();

  await ctx.seed();

  await createConversationTask(ctx.tasks);

  const defined = await ctx.runDefine({
    name: 'Check the tide times',
    brief: 'Read the tide table and report the next high tide.',
    trigger: {
      schedule: { repeat: { frequency: 'weekly', byDay: ['fri'], at: ['08:00'] }, zone: 'owner' },
    },
    tools,
  });

  invariant(defined.status === 'ok', 'task.define accepted the definition');

  await ctx.runFireAt('2027-03-12T08:01:00Z');

  const hash = await ctx.readFiredHash();
  const version = await ctx.readVersion(hash);

  invariant(version, 'the fired version is stored');

  const offered = await ctx.readRunTools(version.tools);

  expect(offered).toStrictEqual(['tasks.list', 'task.message', 'task.report', 'time.now']);
});

test('it offers the task run of a version stored with SDK tool names the tools it lists', async () => {
  const base = setupTest();

  const ctx = await base.startRunTools();

  const [seeded] = await seedTaskVersions(ctx.writer, [
    {
      definitionID: 'check-the-tide-times',
      name: 'Check the tide times',
      brief: 'Read the tide table and report the next high tide.',
      tools: ['mcp__nixie__tasks_list', 'mcp__nixie__time_now'],
    },
  ]);

  invariant(seeded, 'the version is stored');

  const version = await ctx.readVersion(seeded.definitionHash);

  invariant(version, 'the version reads back');

  const offered = await ctx.readRunTools(version.tools);

  expect(offered).toStrictEqual(['tasks.list', 'task.message', 'task.report', 'time.now']);
});

test.each([
  ['reminder.set', buildReminderSetTool],
  ['reminder.update', buildReminderUpdateTool],
  ['reminder.cancel', buildReminderCancelTool],
  ['reminder.snooze', buildReminderSnoozeTool],
  ['reminder.skip', buildReminderSkipTool],
  ['reminders.list', buildRemindersListTool],
])('it allows %s under the starter rules with no approval', async (name, build) => {
  const base = setupTest();

  const ctx = await base.startReminderRules();

  const tool = build(ctx.reminders);
  const decide = readStarterDecisionPoint(() => tool.declaration);

  const decided = await decide(
    buildPolicyCall({ tool: name, toolList: [name], context: 'conversation' }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'allow' });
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

test('it lists a pinned job run the pinned connections of its tool, with their labels, and never an account added later', async () => {
  const base = setupTest();

  const ctx = await base.startPinnedJobs();

  ctx.addAccount('z1z1z1z1z1');

  const listed = await ctx.withRun(
    ['time.now'],
    { 'time.now': ['k3x9m2p7qa', 'p8d2v6n4rc'] },
    async (client) => {
      const found = await client.listTools();

      return found.tools[0]?.inputSchema.properties?.['connection'];
    },
  );

  expect(listed).toStrictEqual({
    oneOf: [
      { const: 'k3x9m2p7qa', description: 'Work: work@example.test' },
      { const: 'p8d2v6n4rc', description: 'Home: home@example.test' },
    ],
  });
});

test('it lists a pinned job run its tool without the connection argument once only one pinned connection lives', async () => {
  const base = setupTest();

  const ctx = await base.startPinnedJobs();

  ctx.forgetAccount('p8d2v6n4rc');

  const listed = await ctx.withRun(
    ['time.now'],
    { 'time.now': ['k3x9m2p7qa', 'p8d2v6n4rc'] },
    async (client) => {
      const found = await client.listTools();

      return Object.keys(found.tools[0]?.inputSchema.properties ?? {});
    },
  );

  expect(listed).not.toContain('connection');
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

  expect(offered).toStrictEqual(['tasks.list', 'task.message', 'task.report']);
});

test('it fails a Google call of a pinned job run to a connection outside its pins, even for an account added after the job was defined', async () => {
  const base = setupTest();

  const ctx = await base.startPinnedJobs();

  ctx.addAccount('z1z1z1z1z1');

  const calls = await ctx.withRun(
    ['gmail.search'],
    { 'gmail.search': ['k3x9m2p7qa', 'p8d2v6n4rc'] },
    async (client) => {
      const outside = await client.callTool({
        name: 'gmail.search',
        arguments: { query: 'tide', connection: 'z1z1z1z1z1' },
      });

      const inside = await client.callTool({
        name: 'gmail.search',
        arguments: { query: 'tide', connection: 'p8d2v6n4rc' },
      });

      return [outside, inside] as const;
    },
  );

  const [outside, inside] = calls;

  expect([outside.isError, JSON.stringify(outside.content), inside.isError === true]).toStrictEqual(
    [true, expect.stringContaining('NOT_PINNED'), false],
  );
});

test('it keeps the pins of a job run that began before its definition was edited to a wider set', async () => {
  const base = setupTest();

  const ctx = await base.startPinnedJobs();

  await ctx.seed();
  await ctx.startConversation();
  await ctx.runDefine({ connections: ['k3x9m2p7qa'], tools: ['time.now'] });
  await ctx.runFireAt('2027-03-12T08:01:00Z');

  const first = await ctx.readFiredVersion();

  invariant(first, 'the fired version is stored');

  ctx.addAccount('z1z1z1z1z1');

  await ctx.runDefine({
    definitionID: 'water-the-tomatoes',
    connections: ['k3x9m2p7qa', 'z1z1z1z1z1'],
  });

  const outside = await ctx.withRun(
    ['gmail.search'],
    { 'gmail.search': first.connections['time.now'] ?? [] },
    (client) =>
      client.callTool({
        name: 'gmail.search',
        arguments: { query: 'tide', connection: 'z1z1z1z1z1' },
      }),
  );

  expect(outside.isError).toBe(true);
});

test('it refuses a child task of a pinned job an account outside the pins of the job', async () => {
  const base = setupTest();

  const ctx = await base.startPinnedJobs();

  const plan = planSandboxStart(
    { name: 'Tide check', brief: 'Check the tides.', tools: ['gmail.search'] },
    {
      tools: ['tasks.list', 'task.message', 'time.now', 'gmail.search'],
      memory: 'none',
      persona: 'default',
      log: 'own',
      connectionPins: { 'gmail.search': ['k3x9m2p7qa'] },
    },
    buildMockTaskStartBounds(),
  );

  invariant(plan.status === 'planned', 'the start is planned');

  const options = plan.options;

  const outside = await ctx.withRun(options.tools, options.connectionPins ?? {}, (client) =>
    client.callTool({
      name: 'gmail.search',
      arguments: { query: 'tide', connection: 'p8d2v6n4rc' },
    }),
  );

  expect([outside.isError, JSON.stringify(outside.content)]).toStrictEqual([
    true,
    expect.stringContaining('NOT_PINNED'),
  ]);
});

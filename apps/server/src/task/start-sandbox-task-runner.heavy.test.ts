import { expect, onTestFinished, test } from 'bun:test';
import { dirname, join } from 'node:path';
import { seedConnectionStatus, startGoogleConnections } from '@heynixie/connections/test-utils';
import type { LogRecord } from '@heynixie/contract';
import { createTestCredentials } from '@heynixie/credentials/test-utils';
import {
  createPathSource,
  makeCheckTaskStart,
  readListedDefinitions,
  runSeed,
} from '@heynixie/definitions';
import { startGmailTools } from '@heynixie/google/test-utils';
import { modelsConfigSchema } from '@heynixie/models';
import { readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import type { ReceivedFrame } from '@heynixie/sandbox/test-utils';
import { buildRunSettings, startSandboxRunner } from '@heynixie/sessions/runner';
import {
  buildStubMemory,
  buildStubToolEndpoint,
  runNextStep,
  startTestSessionHost,
} from '@heynixie/sessions/test-utils';
import {
  buildMockTaskStartBounds,
  readTestTasks,
  seedDefinitionTask,
  writeTestTriggerFire,
} from '@heynixie/tasks/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { startToolEndpoint } from '@heynixie/tools/endpoint';
import { buildToolRegistry } from '@heynixie/tools/registry';
import {
  buildMockToolDefinition,
  testToolTextValues,
  withTestToolClient,
} from '@heynixie/tools/test-utils';
import { triggersProjections } from '@heynixie/triggers/source';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { runJobConnectionStatus } from '../connection/run-job-connection-status';
import { createApprovedItems } from '../test-utils/create-approved-items';
import { createTestClient } from '../test-utils/create-test-client';
import { sendClientMessage } from '../test-utils/send-client-message';
import { startDataLog } from '../test-utils/start-data-log';
import type { InProcessNixieOptions } from '../test-utils/start-in-process-nixie';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

function setupTest() {
  return {
    startTaskRuns: async (config: Pick<InProcessNixieOptions, 'skills'> = {}) => {
      const nixie = await startInProcessNixie({
        ...config,
        roleModelURLs: { task: 'http://127.0.0.1:4040' },
        selectableModelURLs: { 'second-look': 'http://127.0.0.1:4060' },
      });

      const api = await createTestClient(nixie);

      const findTurns = (isOwner: (owner: string) => boolean) =>
        nixie.guest.received.filter(
          (received): received is ReceivedFrame & { frame: { type: 'turn' } } =>
            received.frame.type === 'turn' && isOwner(received.owner),
        );

      return {
        nixie,
        api,
        readTaskTurns: () => findTurns((owner) => owner !== 'conversation'),
        readConversationTurns: () => findTurns((owner) => owner === 'conversation'),
        readStartedTaskID: () => {
          const started = nixie.toolResults.find((result) => result.name === 'task.start');

          invariant(started, 'the conversation started a task');

          return z
            .object({ structuredContent: z.object({ taskID: z.string() }) })
            .parse(JSON.parse(started.result)).structuredContent.taskID;
        },
      };
    },

    // a nixie whose definitions hold one job that lists a skill and fires every 5 minutes
    startSkillJob: async (config: Pick<InProcessNixieOptions, 'isCodeOff'>) => {
      const clock = createFakeClock({ startMs: Date.parse('2027-03-08T21:15:00.000Z') });

      const nixie = await startInProcessNixie({
        ...config,
        clock,
        skills: [
          { name: 'tide-tables', description: 'Reads a tide table.', body: '# Tides\nRead it.' },
        ],
        taskDefinitions: [
          {
            id: 'water-the-tomatoes',
            yaml: [
              'name: Water the tomatoes',
              'brief: Water the tomatoes in the greenhouse and report when done.',
              'skills:',
              '  - tide-tables',
              'trigger:',
              '  schedule:',
              '    every:',
              '      minutes: 5',
              '',
            ].join('\n'),
            instructions: 'Keep the report to one line.\n',
          },
        ],
      });

      await nixie.waitForLogEvent('ready');

      return {
        nixie,
        clock,
        readJobTurns: () =>
          nixie.guest.received.filter(
            (received) => received.frame.type === 'turn' && received.owner !== 'conversation',
          ),
      };
    },

    // a nixie with no code section, whose data holds a fire of one job. The fire pins the version
    // that a seed stored while the code tool was registered, which lists the tool and a skill.
    startPinnedCodeJob: async () => {
      const clock = createFakeClock({ startMs: Date.parse('2027-03-08T21:15:00.000Z') });
      const toolNames = ['task.list', 'task.message', 'task.report', 'code.run'];

      const nixie = await startInProcessNixie({
        isCodeOff: true,
        clock,
        skills: [
          { name: 'tide-tables', description: 'Reads a tide table.', body: '# Tides\nRead it.' },
        ],
        taskDefinitions: [
          {
            id: 'water-the-tomatoes',
            yaml: [
              'name: Water the tomatoes',
              'brief: Water the tomatoes in the greenhouse and report when done.',
              'skills:',
              '  - tide-tables',
              'tools:',
              '  - code.run',
              'trigger:',
              '  schedule:',
              '    every:',
              '      minutes: 5',
              '',
            ].join('\n'),
            instructions: 'Keep the report to one line.\n',
          },
        ],
        beforeStart: async (files) => {
          const stopped = await startDataLog({ ...files, clock });

          const directory = join(dirname(files.configPath), 'definitions');

          try {
            await runSeed({
              log: stopped.context.log,
              source: createPathSource({ directory }),
              tasks: {
                toolNames,
                checkTaskStart: makeCheckTaskStart({
                  bounds: buildMockTaskStartBounds(),
                  toolNames,
                  conversationTools: toolNames,
                }),
              },
              buildPolicy: () => ({ rules: [], tools: [] }),
            });

            const [task] = await readTestTasks(stopped.writer);
            const [listed] = await readListedDefinitions(stopped.writer.db);

            invariant(task && listed, 'the seed stored the job and its version');

            await writeTestTriggerFire(stopped.context, task.id, {
              definitionHash: listed.definitionHash,
              dedupeKey: 'water-the-tomatoes:fire-1',
            });
          } finally {
            await stopped.writer.stop();
          }
        },
      });

      await nixie.waitForLogEvent('ready');

      return {
        nixie,
        readJobTurns: () =>
          nixie.guest.received.filter(
            (received) => received.frame.type === 'turn' && received.owner !== 'conversation',
          ),
      };
    },

    startJobPins: async () => {
      const clock = createFakeClock({ startMs: Date.parse('2027-03-08T21:15:00.000Z') });

      const models = modelsConfigSchema.parse({
        profiles: {
          'chat-direct': {
            harness: 'agent-sdk',
            base_url: 'https://models.example.test',
            credential: 'deployment:anthropic',
            auth_header: 'x-api-key',
            model: 'claude-test-1',
            effort: 'low',
          },
          errands: {
            harness: 'agent-sdk',
            base_url: 'https://models.example.test',
            credential: 'deployment:anthropic',
            auth_header: 'x-api-key',
            model: 'claude-test-errands',
            effort: 'low',
            context_tokens: 200_000,
            prices: { input: 0, cache_write: 0, cache_write_1h: 0, cached_input: 0, output: 0 },
          },
        },
        roles: { conversation: 'chat-direct', task: 'errands' },
      });

      const credentials = await createTestCredentials({
        model_credentials: { anthropic: 'not-a-real-key' },
      });

      const host = await startTestSessionHost({
        clock,
        projections: triggersProjections,
        runSettings: buildRunSettings({ models, credentials, hopLimit: 20, logger: () => {} }),
      });

      const connected = await startGoogleConnections({
        sharedLog: { log: host.context.log, dataDir: host.dataDir },
      });

      for (const code of ['code-work', 'code-home']) {
        const finished = await connected.connect(code);

        invariant(finished.kind === 'finished', 'the consent finishes');
      }

      const [work, home] = await connected.readRows();

      invariant(work && home, 'both connections are stored');

      const gmail = await startGmailTools();

      gmail.site.addConnection(work.short_id, { isPolled: false });
      gmail.site.addConnection(home.short_id, { isPolled: false });

      const registry = buildToolRegistry(
        [
          ...['task.list', 'task.message', 'task.report'].map((name) =>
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
          gmail.findAction('gmail.search').tool,
        ],
        testToolTextValues,
      );

      const endpoint = await startToolEndpoint({
        logger: () => {},
        socketDir: join(host.dataDir, 'run-tools'),
        registry,
        decide: readStarterDecisionPoint(
          (tool) => registry.findTool(tool)?.definition.declaration ?? null,
        ),
        log: host.context.log,
        readConnectionScope: () => connected.connections.readToolScope(),
        definitions: host.context.definitions,
        queue: {
          enqueue: () => Promise.resolve({ status: 'queued', actionID: 'action-1' }),
          readRepeat: () => Promise.resolve(null),
          readOpenRepeat: () => Promise.resolve(null),
          readOpenAsk: () => Promise.resolve(null),
          waitForOutcome: () => Promise.resolve(null),
        },
      });

      onTestFinished(() => endpoint.stop());

      const stubTools = buildStubToolEndpoint();

      const runner = await startSandboxRunner({
        context: host.context,
        models,
        credentials,
        sandboxes: host.sandboxes,
        images: { conversation: 'nixie-conversation-0123456789ab' },
        tools: stubTools.endpoint,
        memory: () =>
          buildStubMemory({ pinned: [], pinnedUse: { items: 0, tokens: 0, budget: 2000 } }),
        getDefinitions: () => ({
          persona: 'You are Pip.',
          prompts: {},
          personaHash: 'sha256:persona-test',
          policyHash: 'sha256:policy-test',
        }),
        memorySettings: { rebuildTokens: 30_000, ownerName: 'Robin', agentNames: [] },
        memoryReadTools: [],
        skillMountTools: [],
        skillMountToolsOff: [],
        compaction: { threshold: 0.8, headsUp: 0.7, summaryTokens: 2000 },
        defaultZone: 'Australia/Sydney',
        readConnectionStatus: (pinned, timeZone) =>
          runJobConnectionStatus(connected.connections, pinned, timeZone),
        messaging: {
          directory: [],
          unlisted: [],
          hopLimit: 20,
          ownerName: 'Robin',
          agentName: null,
        },
        clearFetchPauses: () => {},
        log: () => {},
      });

      host.defer(() => runner.stop());

      let fires = 0;

      // what the model of the run gets from the endpoint, with the pins the runner handed it
      const withHandedRun = <Result>(
        use: (client: Parameters<Parameters<typeof withTestToolClient>[1]>[0]) => Promise<Result>,
      ) => {
        const index = stubTools.runs.length - 1;
        const handed = stubTools.runs[index];

        invariant(handed, 'the runner started the run');

        return endpoint
          .startRun({
            runID: `handed-${crypto.randomUUID()}`,
            toolUseMetaKey: null,
            thread: handed.thread,
            tools: [...handed.tools],
            ...(handed.connectionPins === undefined
              ? {}
              : { connectionPins: handed.connectionPins }),
            model: { model: 'claude-test-errands', profile: 'errands' },
          })
          .then((run) => {
            const step = run.startStep('step-fire');

            return withTestToolClient({ target: run.target, token: step.token }, use);
          });
      };

      return {
        ...host,
        connected,
        work,
        home,
        endpoint,
        runs: stubTools.runs,

        // a saved definition of one job pinned to the connections, and a fire of it that the runner runs
        writeJob: (pins: Readonly<Record<string, readonly string[]>>) =>
          seedDefinitionTask(
            { ...host, writer: host.context.log.writer },
            {
              definitionID: 'water-the-tomatoes',
              definitionHash: 'hash-1',
              version: { tools: ['task.list', 'gmail.search'], connections: pins },
            },
          ),
        runFire: async (taskID: string) => {
          fires += 1;

          await writeTestTriggerFire(host.context, taskID, {
            definitionHash: 'hash-1',
            dedupeKey: `water-the-tomatoes:fire-${String(fires)}`,
          });

          await runNextStep(host.context, runner.runStep);
        },

        readHandedTools: async () => {
          const listed = await withHandedRun((client) => client.listTools());

          return JSON.stringify(listed);
        },

        withHandedRun,
      };
    },
  };
}

test("it runs the task that the conversation starts in a worker imp it owns, and the task's report reaches the conversation", async () => {
  const base = setupTest();

  const ctx = await base.startTaskRuns();

  ctx.nixie.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: { name: 'Tide tables', brief: 'Find the high tides at Bramble Quay on Saturday.' },
      },
    },
    { text: 'Passed to the Tide tables task.' },
    { text: 'Saturday has a high tide at 06:42.' },
  );

  ctx.nixie.guest.addKindReplies(
    'worker',
    {
      toolUse: {
        name: 'task.message',
        input: {
          to: 'conversation',
          kind: 'report',
          body: 'High tide at Bramble Quay on Saturday is at 06:42.',
        },
      },
    },
    { text: 'Reported.' },
  );

  await sendClientMessage(
    ctx.api.client,
    { text: 'When is high tide on Saturday?' },
    'Passed to the Tide tables task.',
  );

  await waitForCondition(() =>
    ctx
      .readConversationTurns()
      .some((turn) => turn.frame.input.some((message) => message.text.includes('06:42'))),
  );

  const taskID = ctx.readStartedTaskID();

  const sandboxes = await ctx.nixie.guest.adapter.list(taskID);

  const [taskTurn] = ctx.readTaskTurns();

  expect(
    sandboxes.map((sandbox) => [sandbox.spec.kind, sandbox.spec.owner, sandbox.spec.image]),
  ).toStrictEqual([['worker', taskID, 'nixie-conversation-cccccccccccc']]);

  expect(taskTurn?.owner).toBe(taskID);
  expect(taskTurn?.frame.profile.baseURL).toStartWith('http://127.0.0.1:4040');

  expect(ctx.readConversationTurns().at(-1)?.frame.input.at(-1)?.text).toInclude(
    `<task-message id="`,
  );
});

test("it marks the conversation's turn that the task's report woke as silent, and keeps the text the model still wrote", async () => {
  const base = setupTest();

  const ctx = await base.startTaskRuns();

  ctx.nixie.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: { name: 'Tide tables', brief: 'Find the high tides at Bramble Quay on Saturday.' },
      },
    },
    { text: 'Passed to the Tide tables task.' },
    { toolUse: { name: 'turn.end_silently', input: {} } },
    { text: 'The tide report is in.' },
  );

  ctx.nixie.guest.addKindReplies(
    'worker',
    {
      toolUse: {
        name: 'task.message',
        input: {
          to: 'conversation',
          kind: 'report',
          body: 'High tide at Bramble Quay on Saturday is at 06:42.',
        },
      },
    },
    { text: 'Reported.' },
  );

  await sendClientMessage(
    ctx.api.client,
    { text: 'When is high tide on Saturday?' },
    'Passed to the Tide tables task.',
  );

  const page: { records: readonly LogRecord[] } = { records: [] };

  await waitForCondition(async () => {
    const read = await ctx.api.client.conversation.read({ thread: 'conversation' });

    page.records = read.records;

    return page.records.some((record) => record.isSilentTurn === true);
  });

  const ended = ctx.nixie.toolResults.find((result) => result.name === 'turn.end_silently');

  expect(page.records.filter((record) => record.kind === 'model.reply')).toStrictEqual([
    {
      kind: 'model.reply',
      message: { text: 'Passed to the Tide tables task.' },
      recordedAt: expect.any(Date),
      sequence: expect.any(Number),
      thread: 'conversation',
    },
    {
      kind: 'model.reply',
      message: { text: 'The tide report is in.' },
      recordedAt: expect.any(Date),
      sequence: expect.any(Number),
      thread: 'conversation',
    },
  ]);

  expect(page.records.findLast((record) => record.kind === 'model.turn_ended')).toStrictEqual({
    context: { size: expect.any(Number), window: 200_000 },
    isSilentTurn: true,
    kind: 'model.turn_ended',
    recordedAt: expect.any(Date),
    sequence: expect.any(Number),
    thread: 'conversation',
  });

  expect(JSON.parse(ended?.result ?? '{}')).toStrictEqual({
    _meta: {
      'claude/endTurn': true,
      'io.modelcontextprotocol/serverInfo': { name: 'nixie', version: expect.any(String) },
    },
    content: [],
    structuredContent: {
      note: 'This turn ends with nothing sent. Write no more text.',
    },
  });
});

test("it gives a stranger's tool run the task tools, the clock and the silent end alone, under the task prompt with no persona or memory", async () => {
  const held = Promise.withResolvers<void>();

  onTestFinished(() => {
    held.resolve();
  });

  const base = setupTest();

  const ctx = await base.startTaskRuns();

  ctx.nixie.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: {
          name: 'Tide tables',
          brief: 'Find the high tides at Bramble Quay on Saturday.',
          persona: 'none',
        },
      },
    },
    { text: 'Passed to the Tide tables task.' },
  );

  // The step's token lists the run's tools only while the step runs, so the reply holds it open.
  ctx.nixie.guest.addKindReplies('worker', { text: 'Working on it.', gate: () => held.promise });

  await sendClientMessage(
    ctx.api.client,
    { text: 'When is high tide on Saturday?' },
    'Passed to the Tide tables task.',
  );

  await waitForCondition(() => ctx.readTaskTurns().length === 1);

  const [taskTurn] = ctx.readTaskTurns();

  invariant(taskTurn, 'the task ran a turn');

  const tools = await ctx.nixie.readToolNames(taskTurn);

  const input = taskTurn.frame.input.map((message) => message.text).join('\n');

  expect(tools).toIncludeSameMembers([
    'task.list',
    'task.message',
    'task.report',
    'time.now',
    'turn.end_silently',
  ]);

  expect(taskTurn.frame.systemPrompt).toStartWith('You are "Tide tables", a task working for');
  expect(input).toInclude('Find the high tides at Bramble Quay on Saturday.');
  expect(taskTurn.frame.systemPrompt).not.toInclude('You are nixie.');
  expect(input).not.toInclude('type="pinned-memory"');
  expect(input).not.toInclude('type="retrieved-memory"');
});

test('it runs a stranger that the conversation starts on another model, and its report returns as a task message', async () => {
  const base = setupTest();

  const ctx = await base.startTaskRuns();

  ctx.nixie.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: {
          name: 'Second look',
          brief: 'Find the weak points in the four-bed garden plan.',
          model: 'second-look',
          persona: 'none',
          memory: 'none',
          tools: ['time.now'],
        },
      },
    },
    { text: 'Passed to the Second look task.' },
    { text: 'The second look found one weak point.' },
  );

  ctx.nixie.guest.addKindReplies(
    'worker',
    {
      toolUse: {
        name: 'task.message',
        input: {
          to: 'conversation',
          kind: 'report',
          body: 'The north bed gets no afternoon sun.',
        },
      },
    },
    { text: 'Reported.' },
  );

  await sendClientMessage(
    ctx.api.client,
    { text: 'Get a second opinion on the garden plan.' },
    'Passed to the Second look task.',
  );

  await waitForCondition(() =>
    ctx
      .readConversationTurns()
      .some((turn) =>
        turn.frame.input.some((message) => message.text.includes('no afternoon sun')),
      ),
  );

  const [taskTurn] = ctx.readTaskTurns();
  const report = ctx.readConversationTurns().at(-1)?.frame.input.at(-1)?.text ?? '';

  invariant(taskTurn);

  expect(taskTurn.frame.profile).toStrictEqual({
    harness: 'agent-sdk',
    model: 'claude-second-look-test-model',
    baseURL: 'http://127.0.0.1:4060',
    authHeader: 'bearer',
    effort: 'low',
    contextTokens: null,
    cacheTTL: '5m',
    requestRewrite: null,
  });

  expect(taskTurn.frame.systemPrompt).not.toInclude('You are nixie.');

  expect(report).toMatch(
    /<task-message id="\w+" from="task: Second look \(\w+\)" kind="report"[^>]*>\nThe north bed gets no afternoon sun\./u,
  );
});

test("it purges the session of a started task that reads memory when the user forgets an item, and the task's next turn opens a new session", async () => {
  const base = setupTest();

  const ctx = await base.startTaskRuns();

  // BM25 ranks nothing in an index of 1 or 2 items, so per-turn retrieval needs 3 to place one
  const [key] = await createApprovedItems(ctx.nixie, ctx.api.client, [
    'The spare key sits under the blue flowerpot',
    'Allergic to hazelnuts',
    'Prefers window seats on trains',
  ]);

  ctx.nixie.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: {
          name: 'Key check',
          brief: 'Check where the spare key is kept.',
          persona: 'default',
          memory: 'read',
        },
      },
    },
    { text: 'Passed to the Key check task.' },
  );

  ctx.nixie.guest.addKindReplies('worker', { text: 'Checked.' }, { text: 'Checked again.' });

  await sendClientMessage(
    ctx.api.client,
    { text: 'Where is the spare key kept?' },
    'Passed to the Key check task.',
  );

  await waitForCondition(() => ctx.readTaskTurns().length === 1);

  const taskID = ctx.readStartedTaskID();

  const [sandbox] = await ctx.nixie.guest.adapter.list(taskID);

  invariant(sandbox);

  await ctx.api.client.memory.forget({ clientActionID: crypto.randomUUID(), ...key, version: 1 });

  ctx.nixie.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.message',
        input: { to: taskID, kind: 'request', body: 'Check the key once more.' },
      },
    },
    { text: 'Asked the Key check task again.' },
  );

  await sendClientMessage(
    ctx.api.client,
    { text: 'Ask it to check again.' },
    'Asked the Key check task again.',
  );

  await waitForCondition(() => ctx.readTaskTurns().length === 2);

  const [first, second] = ctx.readTaskTurns();

  expect(ctx.nixie.guest.purged).toContain(sandbox.id);
  expect(first?.frame.resume).toBeNull();
  expect(second?.frame.resume).toBeNull();
});

test('it claims and answers a message to the conversation while every claim loop of the started tasks is busy', async () => {
  const held = Promise.withResolvers<void>();

  onTestFinished(() => {
    held.resolve();
  });

  const base = setupTest();

  const ctx = await base.startTaskRuns();

  ctx.nixie.guest.addKindReplies(
    'conversation',
    { toolUse: { name: 'task.start', input: { name: 'Tide tables', brief: 'Find the tides.' } } },
    { toolUse: { name: 'task.start', input: { name: 'Moon phases', brief: 'List the moons.' } } },
    { text: 'Started both.' },
    { text: 'It is sunny at the quay.' },
  );

  ctx.nixie.guest.addKindReplies(
    'worker',
    { text: 'Still on the tides.', gate: () => held.promise },
    { text: 'Still on the moons.', gate: () => held.promise },
  );

  await sendClientMessage(ctx.api.client, { text: 'Start the tides and moons.' }, 'Started both.');
  await waitForCondition(() => ctx.readTaskTurns().length === 2);

  const answered = await sendClientMessage(
    ctx.api.client,
    { text: 'Is it sunny at the quay?' },
    'It is sunny at the quay.',
  );

  const busy = ctx.readTaskTurns().length;

  expect(answered.map((record) => record.message?.text)).toContain('It is sunny at the quay.');
  expect(busy).toBe(2);
});

test("it gives a task the conversation's records through log.read with thread conversation, and records its own call on its own thread", async () => {
  const base = setupTest();

  const ctx = await base.startTaskRuns();

  ctx.nixie.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: {
          name: 'Note taker',
          brief: 'Read the conversation and report what the owner asked.',
          memory: 'read',
          tools: ['log.read'],
        },
      },
    },
    { text: 'Passed to the Note taker task.' },
    { text: 'The note taker read the log.' },
  );

  ctx.nixie.guest.addKindReplies(
    'worker',
    { toolUse: { name: 'log.read', input: { thread: 'conversation' } } },
    {
      toolUse: {
        name: 'task.message',
        input: { to: 'conversation', kind: 'report', body: 'Read the log.' },
      },
    },
    { text: 'Reported.' },
  );

  await sendClientMessage(
    ctx.api.client,
    { text: 'Plan a lantern walk for Friday.' },
    'Passed to the Note taker task.',
  );

  await waitForCondition(() => ctx.nixie.toolResults.some((result) => result.name === 'log.read'));

  const taskID = ctx.readStartedTaskID();
  const read = ctx.nixie.toolResults.find((result) => result.name === 'log.read');

  const taskThread = await ctx.api.client.conversation.read({ thread: taskID });

  expect(read?.result).toInclude('Plan a lantern walk for Friday.');
  expect(read?.result).toInclude('"role":"owner"');

  expect(
    taskThread.records
      .filter((record) => record.kind === 'tool_called' || record.kind === 'tool_result')
      .map((record) => record.kind),
  ).toIncludeAllMembers(['tool_called', 'tool_result']);
});

test('it gives a task a conversation entry whole through log.read with record', async () => {
  const base = setupTest();

  const ctx = await base.startTaskRuns();

  ctx.nixie.guest.addKindReplies('conversation', { text: 'Noted the lantern walk.' });

  const records = await sendClientMessage(
    ctx.api.client,
    { text: 'Plan a lantern walk for Friday.' },
    'Noted the lantern walk.',
  );

  const owner = records.find(
    (record) => record.message?.text === 'Plan a lantern walk for Friday.',
  );

  invariant(owner, 'the owner message is in the conversation');

  ctx.nixie.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: {
          name: 'Note taker',
          brief: 'Read one entry of the conversation and report.',
          memory: 'read',
          tools: ['log.read'],
        },
      },
    },
    { text: 'Passed to the Note taker task.' },
    { text: 'The note taker read it.' },
  );

  ctx.nixie.guest.addKindReplies(
    'worker',
    { toolUse: { name: 'log.read', input: { record: String(owner.sequence) } } },
    {
      toolUse: {
        name: 'task.message',
        input: { to: 'conversation', kind: 'report', body: 'Read it.' },
      },
    },
    { text: 'Reported.' },
  );

  await sendClientMessage(
    ctx.api.client,
    { text: 'Ask the note taker to read it.' },
    'Passed to the Note taker task.',
  );

  await waitForCondition(() => ctx.nixie.toolResults.some((result) => result.name === 'log.read'));

  const read = ctx.nixie.toolResults.find((result) => result.name === 'log.read');

  expect(read?.result).toInclude(`"eventID":"${String(owner.sequence)}","role":"owner"`);
  expect(read?.result).toInclude('Plan a lantern walk for Friday.');
  expect(read?.result).toInclude('"next":null');
});

test("it purges a task's session and drops what the task read from the conversation when the user forgets that message", async () => {
  const base = setupTest();

  const ctx = await base.startTaskRuns();

  ctx.nixie.guest.addKindReplies('conversation', { text: 'Noted the lantern walk.' });

  const records = await sendClientMessage(
    ctx.api.client,
    { text: 'Plan a lantern walk for Friday.' },
    'Noted the lantern walk.',
  );

  const owner = records.find(
    (record) => record.message?.text === 'Plan a lantern walk for Friday.',
  );

  invariant(owner, 'the owner message is in the conversation');

  ctx.nixie.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: {
          name: 'Note taker',
          brief: 'Read one entry of the conversation and report.',
          memory: 'none',
          tools: ['log.read'],
        },
      },
    },
    { text: 'Passed to the Note taker task.' },
  );

  ctx.nixie.guest.addKindReplies(
    'worker',
    { toolUse: { name: 'log.read', input: { record: String(owner.sequence) } } },
    { text: 'Read it.' },
    { text: 'Read nothing more.' },
  );

  await sendClientMessage(
    ctx.api.client,
    { text: 'Ask the note taker to read it.' },
    'Passed to the Note taker task.',
  );

  await waitForCondition(() => ctx.nixie.toolResults.some((result) => result.name === 'log.read'));

  const readBefore = ctx.nixie.toolResults.find((result) => result.name === 'log.read')?.result;
  const taskID = ctx.readStartedTaskID();

  const [sandbox] = await ctx.nixie.guest.adapter.list(taskID);

  invariant(sandbox);

  await ctx.api.client.conversation.forget({
    clientActionID: crypto.randomUUID(),
    thread: 'conversation',
    sequence: owner.sequence,
  });

  ctx.nixie.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.message',
        input: { to: taskID, kind: 'request', body: 'Say what you read.' },
      },
    },
    { text: 'Asked the Note taker.' },
  );

  const turnsBefore = ctx.readTaskTurns().length;

  await sendClientMessage(ctx.api.client, { text: 'Ask it again.' }, 'Asked the Note taker.');
  await waitForCondition(() => ctx.readTaskTurns().length > turnsBefore);

  const next = ctx.readTaskTurns().at(-1);

  invariant(next);

  expect(readBefore).toInclude('lantern walk');
  expect(ctx.nixie.guest.purged).toContain(sandbox.id);
  expect(next.frame.resume).toBeNull();
  expect(next.frame.input.map((message) => message.text).join('\n')).not.toInclude('lantern walk');
});

test("it gives a task that the conversation starts with one skill that skill's instructions through skill.read, and refuses a skill off its list", async () => {
  const base = setupTest();

  const ctx = await base.startTaskRuns({
    skills: [
      {
        name: 'tide-tables',
        description: 'Reads a tide table.',
        body: '# Tides\nRead the HW column.',
      },
      { name: 'knot-tying', description: 'Ties a bowline.', body: '# Knots\nTie a bowline.' },
    ],
  });

  ctx.nixie.guest.addKindReplies(
    'conversation',
    {
      toolUse: {
        name: 'task.start',
        input: {
          name: 'Fresh reader',
          brief: 'Read the tide-tables skill and report what it tells you to do.',
          persona: 'none',
          memory: 'none',
          skills: ['tide-tables'],
        },
      },
    },
    { text: 'Passed to the Fresh reader task.' },
    { text: 'The fresh reader read the skill.' },
  );

  ctx.nixie.guest.addKindReplies(
    'worker',
    { toolUse: { name: 'skill.read', input: { name: 'tide-tables' } } },
    { toolUse: { name: 'skill.read', input: { name: 'knot-tying' } } },
    {
      toolUse: {
        name: 'task.message',
        input: { to: 'conversation', kind: 'report', body: 'It says to read the HW column.' },
      },
    },
    { text: 'Reported.' },
  );

  await sendClientMessage(
    ctx.api.client,
    { text: 'Check the tide skill with fresh eyes.' },
    'Passed to the Fresh reader task.',
  );

  await waitForCondition(
    () => ctx.nixie.toolResults.filter((result) => result.name === 'skill.read').length === 2,
  );

  const [read, offList] = ctx.nixie.toolResults.filter((result) => result.name === 'skill.read');

  expect(read?.result).toInclude('Read the HW column.');
  expect(offList?.result).toInclude('the skill knot-tying is not on your skill list');
  expect(offList?.result).not.toInclude('Tie a bowline.');
});

test('it gives a job run that lists a skill the skill tools alone, and names no tool the registry lacks, when the code section is absent', async () => {
  const held = Promise.withResolvers<void>();

  onTestFinished(() => {
    held.resolve();
  });

  const base = setupTest();

  const ctx = await base.startSkillJob({ isCodeOff: true });

  // The step's token lists the run's tools only while the step runs, so the reply holds it open.
  ctx.nixie.guest.addKindReplies('worker', { text: 'Watering.', gate: () => held.promise });
  ctx.clock.advance(300_000);

  await waitForCondition(() => ctx.readJobTurns().length === 1);

  const [jobTurn] = ctx.readJobTurns();

  invariant(jobTurn, 'the job ran a turn');

  const tools = await ctx.nixie.readToolNames(jobTurn);

  expect({
    skillTools: tools.filter((name) => /^(?:skill|code)\./u.test(name)).toSorted(),
    unknownTools: ctx.nixie
      .readLogEvents()
      .filter((event) => event.event === 'tools.run_tool_unknown')
      .map((event) => event['tool']),
  }).toStrictEqual({
    skillTools: ['skill.read', 'skill.reload', 'skill.reload_all'],
    unknownTools: [],
  });
});

test('it leaves the code tool out of a job run pinned to a version that lists it and a skill, and names no tool the registry lacks, when the code section is absent', async () => {
  const held = Promise.withResolvers<void>();

  onTestFinished(() => {
    held.resolve();
  });

  const base = setupTest();

  const ctx = await base.startPinnedCodeJob();

  // The step's token lists the run's tools only while the step runs, so the reply holds it open.
  ctx.nixie.guest.addKindReplies('worker', { text: 'Watering.', gate: () => held.promise });

  await waitForCondition(() => ctx.readJobTurns().length === 1);

  const [jobTurn] = ctx.readJobTurns();

  invariant(jobTurn, 'the job ran a turn');

  const tools = await ctx.nixie.readToolNames(jobTurn);

  expect({
    skillTools: tools.filter((name) => /^(?:skill|code)\./u.test(name)).toSorted(),
    unknownTools: ctx.nixie
      .readLogEvents()
      .filter((event) => event.event === 'tools.run_tool_unknown')
      .map((event) => event['tool']),
  }).toStrictEqual({
    skillTools: ['skill.read', 'skill.reload', 'skill.reload_all'],
    unknownTools: [],
  });
});

test('it gives a job run that lists a skill the code tool beside the skill tools when the code section is there', async () => {
  const held = Promise.withResolvers<void>();

  onTestFinished(() => {
    held.resolve();
  });

  const base = setupTest();

  const ctx = await base.startSkillJob({});

  // The step's token lists the run's tools only while the step runs, so the reply holds it open.
  ctx.nixie.guest.addKindReplies('worker', { text: 'Watering.', gate: () => held.promise });
  ctx.clock.advance(300_000);

  await waitForCondition(() => ctx.readJobTurns().length === 1);

  const [jobTurn] = ctx.readJobTurns();

  invariant(jobTurn, 'the job ran a turn');

  const tools = await ctx.nixie.readToolNames(jobTurn);

  expect(tools.filter((name) => /^(?:skill|code)\./u.test(name)).toSorted()).toStrictEqual([
    'code.run',
    'skill.read',
    'skill.reload',
    'skill.reload_all',
  ]);
});

test('it denies at stage 2 a call of a job run to a connection outside the pins its saved definition handed the run', async () => {
  const base = setupTest();

  const ctx = await base.startJobPins();
  const taskID = await ctx.writeJob({ 'gmail.search': [ctx.work.short_id] });

  await ctx.runFire(taskID);

  const calls = await ctx.withHandedRun(async (client) => {
    const outside = await client.callTool({
      name: 'gmail.search',
      arguments: { query: 'tide', connection: ctx.home.short_id },
    });

    const inside = await client.callTool({
      name: 'gmail.search',
      arguments: { query: 'tide', connection: ctx.work.short_id },
    });

    return [outside, inside] as const;
  });

  const [outside, inside] = calls;

  expect([outside.isError, JSON.stringify(outside.content), inside.isError === true]).toStrictEqual(
    [true, expect.stringContaining('is not on this run'), false],
  );
});

test('it gives the model the system prompt and the tool list byte for byte when a pinned connection needs consent, and tells it in the first input', async () => {
  const base = setupTest();

  const ctx = await base.startJobPins();

  const taskID = await ctx.writeJob({
    'gmail.search': [ctx.work.short_id, ctx.home.short_id],
  });

  await ctx.runFire(taskID);

  const listWorking = await ctx.readHandedTools();

  await seedConnectionStatus(ctx.connected, ctx.work.connection_id, { status: 'needs_consent' });

  await ctx.runFire(taskID);

  const listBroken = await ctx.readHandedTools();

  const [working, broken] = ctx.guest.turns;

  invariant(working && broken, 'each fire ran a turn');

  const inputOf = (turn: typeof working) => turn.input.map((message) => message.text).join('\n');

  expect([
    broken.systemPrompt,
    listBroken,
    inputOf(working).includes('needs consent'),
    inputOf(broken).includes('needs consent'),
  ]).toStrictEqual([working.systemPrompt, listWorking, false, true]);
});

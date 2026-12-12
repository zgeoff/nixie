import { expect, mock, onTestFinished, test } from 'bun:test';
import { readLedger } from '@heynixie/budgets';
import { readLinkTarget } from '@heynixie/connectors/web';
import { createTestCredentials } from '@heynixie/credentials/test-utils';
import { erasureFinishedCodec } from '@heynixie/log/erasure';
import type { Definitions, JSONObject, RecordInput } from '@heynixie/log/records';
import {
  withWriteTransaction,
  writeRecords,
  writeRecordsInTransaction,
} from '@heynixie/log/records';
import { removeTestRecordKey } from '@heynixie/log/test-utils';
import type { ModelMeter } from '@heynixie/models';
import {
  buildTaskRunLimits,
  modelMessageCodec,
  modelRequestEndedCodec,
  modelsConfigSchema,
  withSandboxCounts,
  writeTranscriptInvalidations,
} from '@heynixie/models';
import { buildStubModelMeter, seedTranscriptRecords } from '@heynixie/models/test-utils';
import type { Sandbox, SandboxAdapter, SecretSpec } from '@heynixie/sandbox';
import { writeInboxRecords } from '@heynixie/tasks/inbox';
import {
  buildStepRunID,
  buildTaskStartTool,
  setFaultPointHandler,
  writeStepCommit,
} from '@heynixie/tasks/runner';
import { readOpenRun } from '@heynixie/tasks/runs';
import {
  claimTask,
  createConversationTask,
  runTaskStep,
  taskLimitNoticeCodec,
  writeTaskControl,
  writeTaskLimitRaise,
} from '@heynixie/tasks/task';
import {
  buildMockTaskStartBounds,
  readTestTaskProgress,
  seedDefinitionTask,
  writeTestTaskMessage,
  writeTestTriggerFire,
} from '@heynixie/tasks/test-utils';
import { waitForCondition } from '@heynixie/testing';
import type { ToolSource } from '@heynixie/tools/definition';
import { toolCalledCodec } from '@heynixie/tools/records';
import {
  buildMockToolCall,
  buildMockToolContext,
  buildServerToolSource,
} from '@heynixie/tools/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import type { StartLoopGuest } from '../loop/types';
import { buildCountAnswer } from '../test-utils/build-count-answer';
import { buildMockLoopAnswer } from '../test-utils/build-mock-loop-answer';
import { buildScriptedLoopGuest } from '../test-utils/build-scripted-loop-guest';
import { buildSeeder } from '../test-utils/build-seeder';
import { buildStubMemory } from '../test-utils/build-stub-memory';
import { buildStubToolEndpoint } from '../test-utils/build-stub-tool-endpoint';
import { readRecordsByKind } from '../test-utils/read-records-by-kind';
import { runNextStep } from '../test-utils/run-next-step';
import { startTestSessionHost } from '../test-utils/start-test-session-host';
import type { InStepActions } from '../types';
import type { StepCaptureInput } from '../utils/open-step-capture';
import { buildRunSettings } from './build-run-settings';
import { readRunUsage } from './read-run-usage';
import type { SandboxRunnerOptions } from './sandbox-runner-options';
import { startSandboxRunner } from './start-sandbox-runner';

async function setupTest(
  options: {
    readonly isGatewayMetered?: boolean;
    readonly taskRunLimits?: { readonly default: { readonly turns: number } };
    readonly sources?: readonly ToolSource[];

    // the credential of the task role's profile
    readonly taskCredential?: string;

    // the harness of the task role's profile and of the selectable model's, where loop makes each
    // task step a loop step
    readonly taskHarness?: 'agent-sdk' | 'loop';
  } = {},
) {
  const clock = createFakeClock({ startMs: 1_000_000 });
  const loopFields = { harness: 'loop', api: 'anthropic-messages', context_window: 200_000 };

  const errandsHarness = {
    'agent-sdk': { harness: 'agent-sdk', auth_header: 'x-api-key', context_tokens: 200_000 },
    loop: loopFields,
  }[options.taskHarness ?? 'agent-sdk'];

  const routerHarness = {
    'agent-sdk': { harness: 'agent-sdk', auth_header: 'bearer', outside_claude: false },
    loop: loopFields,
  }[options.taskHarness ?? 'agent-sdk'];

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
        ...errandsHarness,
        base_url: 'https://models.example.test',
        credential: options.taskCredential ?? 'deployment:anthropic',
        model: 'claude-test-errands',
        effort: 'low',
        prices: { input: 0, cache_write: 0, cache_write_1h: 0, cached_input: 0, output: 0 },
      },
      'router-b': {
        ...routerHarness,
        base_url: 'https://router.example.test/anthropic',
        credential: 'deployment:router',
        model: 'other-family-test-3',
        effort: 'low',
        prices: { input: 3, cache_write: 3, cache_write_1h: 3, cached_input: 0.3, output: 15 },
      },
    },
    roles: { conversation: 'chat-direct', task: 'errands' },
    selectable: {
      'second-look': { profile: 'router-b', description: 'Another family' },
    },
    ...(options.taskRunLimits === undefined ? {} : { limits: { taskRun: options.taskRunLimits } }),
  });

  const credentials = await createTestCredentials({
    model_credentials: { anthropic: 'not-a-real-key', router: 'not-a-real-token' },
  });

  const events: string[] = [];

  // the gateway that a test passes to its runner, which the end of a task run reads through
  const metered: { gateway: Pick<ModelMeter, 'readSandbox'> | undefined } = {
    gateway: undefined,
  };

  const host = await startTestSessionHost({
    ...(options.sources === undefined ? {} : { sources: options.sources }),
    clock,
    runSettings: buildRunSettings({
      models,
      credentials,
      hopLimit: 20,
      logger: (event) => {
        events.push(event);
      },
      ...(options.isGatewayMetered === true
        ? {
            gateway: {
              readSandbox: (name) =>
                metered.gateway?.readSandbox(name) ?? Promise.resolve({ kind: 'not_found' }),
            },
          }
        : {}),
    }),
  });

  const tools = buildStubToolEndpoint();
  const clearFetchPauses = mock<() => void>();

  const noMemory = buildStubMemory({
    pinned: [],
    pinnedUse: { items: 0, tokens: 0, budget: 2000 },
  });

  const startRunner = async (
    parts: Partial<
      Pick<
        SandboxRunnerOptions,
        | 'tools'
        | 'memory'
        | 'gateway'
        | 'turnInputs'
        | 'inStepActions'
        | 'sandboxes'
        | 'skills'
        | 'skillMountTools'
        | 'skillMountToolsOff'
        | 'loop'
      >
    > = {},
  ) => {
    metered.gateway = parts.gateway ?? metered.gateway;

    const runner = await startSandboxRunner({
      context: host.context,
      models,
      credentials,
      sandboxes: parts.sandboxes ?? host.sandboxes,
      images: { conversation: 'nixie-conversation-0123456789ab', loop: 'nixie-loop-0123456789ab' },
      tools: parts.tools ?? tools.endpoint,
      memory: parts.memory ?? (() => noMemory),
      ...(parts.gateway === undefined ? {} : { gateway: parts.gateway }),
      ...(parts.turnInputs === undefined ? {} : { turnInputs: parts.turnInputs }),
      getDefinitions: () => ({
        persona: 'You are Pip.',
        prompts: {},
        personaHash: 'sha256:persona-test',
        policyHash: 'sha256:policy-test',
      }),
      memorySettings: {
        rebuildTokens: 30_000,
        ownerName: 'Robin',
        agentNames: [],
      },
      memoryReadTools: ['memory.recall', 'moment.find'],
      skillMountTools: parts.skillMountTools ?? ['code.run'],
      skillMountToolsOff: parts.skillMountToolsOff ?? [],
      compaction: { threshold: 0.8, headsUp: 0.7, summaryTokens: 2000 },
      defaultZone: 'UTC',
      messaging: { directory: [], unlisted: [], hopLimit: 20, ownerName: 'Robin', agentName: null },
      clearFetchPauses,
      log: (event) => {
        events.push(event);
      },
      ...(parts.inStepActions === undefined ? {} : { inStepActions: parts.inStepActions }),
      ...(parts.skills === undefined ? {} : { skills: parts.skills }),
      ...(parts.loop === undefined ? {} : { loop: parts.loop }),
    });

    host.defer(() => runner.stop());

    return runner;
  };

  return {
    ...host,
    clock,
    credentials,
    runs: tools.runs,
    steps: tools.steps,
    events,
    clearFetchPauses,
    startRunner,
    seed: buildSeeder(host),

    // the task.start tool, with the start bounds that the models config gives
    startTask: async (claim: Parameters<typeof buildStepRunID>[0], input: JSONObject) => {
      const tool = buildTaskStartTool(
        host.context,
        { hopLimit: 20, ownerName: 'Robin' },
        buildMockTaskStartBounds({
          limits: {
            default: buildTaskRunLimits(models.limits.taskRun.default),
            max: buildTaskRunLimits(models.limits.taskRun.max),
          },
        }),
      );

      const outcome = await tool.run(
        buildMockToolCall({ tool: 'task.start', input }),
        buildMockToolContext({ run: { thread: 'conversation', stepRunID: buildStepRunID(claim) } }),
      );

      invariant(outcome.status === 'ok', 'the task starts');

      const taskID = outcome.result['taskID'];

      invariant(typeof taskID === 'string', 'the started task has an ID');

      return taskID;
    },
    writeDefinitionTask: (seed: Parameters<typeof seedDefinitionTask>[1]) =>
      seedDefinitionTask({ ...host, writer: host.context.log.writer }, seed),
    writeFire: (taskID: string, definitionHash: string, dedupeKey: string) =>
      writeTestTriggerFire(host.context, taskID, { definitionHash, dedupeKey }),
    writeMessage: (taskID: string, text: string) =>
      writeInboxRecords(host.context, [
        {
          kind: 'owner_message',
          definitions: host.context.definitions(),
          thread: taskID,
          erasable: { text },
        },
      ]),
    writeTaskMessage: (taskID: string, body: string) =>
      writeInboxRecords(host.context, [
        {
          kind: 'task_message',
          definitions: host.context.definitions(),
          thread: taskID,
          payload: {
            messageID: 'q8v3m1x7ka',
            from: 'conversation',
            to: taskID,
            kind: 'request',
            replyTo: null,
            onBehalfOf: [],
            hop: 1,
            hopLimit: 20,
            wake: true,
            woke: true,
            source: 'task:conversation',
          },
          erasable: { body },
        },
      ]),
    runNextStep: (runner: Awaited<ReturnType<typeof startRunner>>) =>
      runNextStep(host.context, runner.runStep),
    runNextStepWithNoRetryDelay: async (runner: Awaited<ReturnType<typeof startRunner>>) => {
      const claim = await claimTask(host.context, { holder: 'runner-a', leaseMs: 60_000 });

      invariant(claim !== null, 'a task has work to claim');

      await runTaskStep(host.context, claim, {
        runStep: runner.runStep,
        leaseMs: 60_000,
        logger: () => {},
        maxStepErrors: 3,
        retryDelayMs: 0,
        maxRetryDelayMs: 0,
      });
    },
    readKinds: (kind: string) => readRecordsByKind(host.context.log, kind),
    readBriefIDs: async (): Promise<string[]> => {
      const records = await readRecordsByKind(host.context.log, 'task.run_opened');

      return records.map((record) => {
        const briefID = record.payload['briefID'];

        invariant(typeof briefID === 'string', 'a task run opens with a brief ID');

        return briefID;
      });
    },

    // the finish of a forget of one record, or of an expiry, as the erasure runner writes it
    finishForget: (kind: 'record' | 'expiry') =>
      withWriteTransaction(host.context.log.writer, async (tx) => {
        if (kind !== 'expiry') {
          await writeTranscriptInvalidations(host.context, tx);
        }

        await writeRecordsInTransaction(tx, host.context.log, [
          {
            kind: erasureFinishedCodec.kind,
            definitions: host.context.definitions(),
            payload: erasureFinishedCodec.encode({
              erasureID: crypto.randomUUID(),
              kind,
              targetID: 'record-hives',
              shortID: null,
              by: 'user',
              removedKeys: 1,
            }),
          },
        ]);
      }),

    // a finish whose invalidation removed the keys and whose transaction then threw, as a failed
    // write of the backup floor does; it gives how the finish settled
    failForgetFinish: async () => {
      const [settled] = await Promise.allSettled([
        withWriteTransaction(host.context.log.writer, async (tx) => {
          await writeTranscriptInvalidations(host.context, tx);

          throw new Error('the backup floor could not be written');
        }),
      ]);

      return settled.status;
    },
    writeLegacyOpening: (taskID: string) =>
      writeRecords(host.context.log, [
        {
          kind: 'model.session_opened',
          definitions: host.context.definitions(),
          thread: taskID,
          payload: {},
        },
      ]),
  };
}

test.each([
  {
    name: 'a task report',
    buildRecord: (taskID: string, definitions: Definitions): RecordInput => ({
      kind: 'task_message',
      definitions,
      thread: taskID,
      payload: {
        messageID: 'q8v3m1x7ka',
        from: 'conversation',
        to: taskID,
        kind: 'report',
        replyTo: null,
        onBehalfOf: [],
        hop: 1,
        hopLimit: 20,
        wake: true,
        woke: true,
        source: 'task:conversation',
      },
      erasable: { body: 'The ferry runs at 09:25.' },
    }),
  },
  {
    name: 'a timer',
    buildRecord: (taskID: string, definitions: Definitions): RecordInput => ({
      kind: 'timer.fired',
      definitions,
      thread: taskID,
      payload: { timerID: 'tide-check', taskID, dueAt: 1000, firedAt: 1000 },
    }),
  },
])(
  'it ends a task turn that $name alone woke with no task message, keeps the text written before, and records the turn end as silent',
  async (row) => {
    const ctx = await setupTest();
    const starter = await ctx.seed.conversationStep();

    const taskID = await ctx.seed.task({
      starter: starter.claim,
      name: 'Tide tables',
      brief: 'Find the high tides for Saturday.',
    });

    const runner = await ctx.startRunner();

    await ctx.runNextStep(runner);

    const repliesBefore = await ctx.readKinds('model.reply');

    const ends: (string | undefined)[] = [];

    ctx.guest.addReplies({
      text: 'Nothing new on the tides.',
      gate: () => {
        ends.push(ctx.steps.at(-1)?.session?.endSilently?.());

        return Promise.resolve();
      },
    });

    await writeInboxRecords(ctx.context, [row.buildRecord(taskID, ctx.context.definitions())]);

    await ctx.runNextStep(runner);

    const replies = await ctx.readKinds('model.reply');
    const sent = await ctx.readKinds('task_message');
    const ended = await ctx.readKinds('model.turn_ended');

    expect(ends).toStrictEqual(['ended']);

    expect(replies.slice(repliesBefore.length).map((record) => record.erasable)).toStrictEqual([
      { status: 'readable', fields: { text: 'Nothing new on the tides.' } },
    ]);

    expect(sent.filter((record) => record.thread !== taskID)).toStrictEqual([]);

    expect(ended.at(-1)).toStrictEqual({
      sequence: expect.any(Number),
      recordedAt: expect.any(Date),
      kind: 'model.turn_ended',
      definitions: { snapshotHash: 'sha256:test' },
      thread: taskID,
      stepKey: null,
      parent: null,
      contentSource: null,
      decision: null,
      promptCause: null,
      approval: null,
      payload: {
        model: 'claude-test-errands',
        profile: 'errands',
        outcome: 'finished',
        stopReason: 'end_turn',
        turns: 1,
        inputTokens: expect.any(Number),
        outputTokens: expect.any(Number),
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        contextSize: expect.any(Number),
        contextWindow: 200_000,
        dollars: 0,
        pinnedCore: [],
        retrieved: [],
        invalidatedThrough: 0,
        sessionImageBytes: 0,
        sessionImageCount: 0,
        recalledThrough: 0,
        isSilent: true,
      },
      erasable: { status: 'none' },
    });
  },
);

test('it refuses to end a task turn that holds a message from you silently, and records its reply', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  const ends: (string | undefined)[] = [];

  ctx.guest.addReplies({
    text: 'The morning tide is at 06:10.',
    gate: () => {
      ends.push(ctx.steps.at(-1)?.session?.endSilently?.());

      return Promise.resolve();
    },
  });

  await ctx.writeMessage(taskID, 'Only the morning tide, please.');
  await ctx.runNextStep(runner);

  const replies = await ctx.readKinds('model.reply');

  expect(ends).toStrictEqual(['refused']);

  expect(replies.at(-1)).toStrictEqual({
    sequence: expect.any(Number),
    recordedAt: expect.any(Date),
    kind: 'model.reply',
    definitions: { snapshotHash: 'sha256:test' },
    thread: taskID,
    stepKey: null,
    parent: null,
    contentSource: null,
    decision: null,
    promptCause: null,
    approval: null,
    payload: {
      model: 'claude-test-errands',
      profile: 'errands',
      messageID: expect.any(String),
      readSequences: [expect.any(Number)],
      runID: expect.any(String),
    },
    erasable: { status: 'readable', fields: { text: 'The morning tide is at 06:10.' } },
  });
});

test("it keeps a task's plain text on its own thread, with no message to its starter and no channel", async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  ctx.guest.addReplies({ text: 'The morning tide is at 06:10.' });

  await ctx.runNextStep(runner);

  const replies = await ctx.readKinds('model.reply');
  const messages = await ctx.readKinds('task_message');

  expect(replies.map((record) => [record.thread, record.erasable.status])).toStrictEqual([
    [taskID, 'readable'],
  ]);

  expect(messages.map((record) => record.payload['kind'])).toStrictEqual(['request']);
});

test("it runs a started task's first step in a worker imp that the task owns", async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  const sandboxes = await ctx.sandboxes.list(taskID);

  expect(sandboxes.map((sandbox) => sandbox.spec)).toStrictEqual([
    {
      kind: 'worker',
      image: 'nixie-conversation-0123456789ab',
      owner: taskID,
      egress: { kind: 'none' },
      grants: [expect.objectContaining({ host: 'models.example.test' })],
      toolRoute: true,
      limits: { vcpus: 1, memoryMiB: 384, diskMiB: 4096 },
    },
  ]);
});

test("it runs a started task's tool run on its own ID with the tools it is given, the silent end and the task role's model", async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  expect(ctx.runs).toStrictEqual([
    {
      toolUseMetaKey: 'claudecode/toolUseId',
      runID: taskID,
      thread: taskID,
      tools: ['task.list', 'task.message', 'task.report', 'time.now', 'turn.end_silently'],
      skills: [],
      model: { model: 'claude-test-errands', profile: 'errands' },
    },
  ]);
});

test('it runs a started task with its own thread as its log thread', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Note taker',
    brief: 'Save what is worth keeping.',
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  expect(ctx.runs).toStrictEqual([expect.objectContaining({ runID: taskID, thread: taskID })]);
});

test("it opens a started task's first session under the task prompt, with its brief as the first message in the envelope and no start note, persona or memory", async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  const [turn] = ctx.guest.turns;
  const input = turn?.input.map((message) => message.text).join('\n') ?? '';

  expect(turn?.profile.model).toBe('claude-test-errands');
  expect(turn?.systemPrompt).toStartWith('You are "Tide tables", a task working for Robin.');
  expect(turn?.systemPrompt).not.toInclude('You are Pip.');

  expect(input).toMatch(
    /<task-message id="\w+" from="task: conversation" kind="request" sent="[^"]+" fence="(?<fence>\w+)">\nFind the high tides for Saturday\.\n<\/task-message fence="\k<fence>">$/u,
  );

  expect(input).not.toInclude('task-start');
  expect(input).not.toInclude('pinned-memory');
  expect(ctx.guest.received.map((received) => received.owner)).toStrictEqual([taskID]);
});

test('it gives a task started with the persona and no memory no memory block, and a message that waits behind its brief the next turn, with no new wake', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { persona: 'default', memory: 'none' },
  });

  await ctx.writeMessage(taskID, 'Only the morning tide, please.');

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  const [first, second] = ctx.guest.turns;
  const firstInput = first?.input.map((message) => message.text).join('\n') ?? '';
  const secondInput = second?.input.map((message) => message.text).join('\n') ?? '';

  expect(firstInput).not.toInclude('pinned-memory');
  expect(firstInput).toInclude('Find the high tides for Saturday.');
  expect(firstInput).not.toInclude('Only the morning tide, please.');
  expect(secondInput).toInclude('Only the morning tide, please.');
  expect(secondInput).not.toInclude('Find the high tides for Saturday.');
});

test("it rebuilds a started task's session once, with its brief in the new session, when the newest opening carries no brief mark", async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);
  await ctx.writeLegacyOpening(taskID);
  await ctx.writeMessage(taskID, 'Only the morning tide, please.');
  await ctx.runNextStep(runner);
  await ctx.writeMessage(taskID, 'And the evening one.');
  await ctx.runNextStep(runner);

  const [, rebuilt, resumed] = ctx.guest.turns;
  const rebuiltInput = rebuilt?.input.map((message) => message.text).join('\n') ?? '';

  expect(rebuilt?.resume).toBeNull();
  expect(rebuiltInput.split('Find the high tides for Saturday.')).toHaveLength(2);
  expect(rebuiltInput).toInclude('Only the morning tide, please.');
  expect(resumed?.resume?.sessionID).toBeString();
});

test('it sleeps the imp of a step that waits, and wakes the same imp for the next message', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);
  await ctx.writeMessage(taskID, 'Only the morning tide, please.');
  await ctx.runNextStep(runner);

  const slept = await ctx.readKinds('sandbox.slept');
  const woken = await ctx.readKinds('sandbox.woken');

  const turnSandboxes = new Set(ctx.guest.received.map((received) => received.sandboxID));

  expect(slept).toHaveLength(2);
  expect(woken).toHaveLength(1);
  expect(turnSandboxes.size).toBe(1);
});

test('it resumes the same session for the next message', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);
  await ctx.writeMessage(taskID, 'Only the morning tide, please.');
  await ctx.runNextStep(runner);

  const [first, second] = ctx.guest.turns;

  expect(second?.resume?.sessionID).toBeString();
  expect(first?.resume).toBeNull();
});

test("it starts a task's tool run again on the step after a start that failed", async () => {
  const ctx = await setupTest();

  const failing = buildStubToolEndpoint({ failedStarts: 1 });

  const starter = await ctx.seed.conversationStep();

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner({ tools: failing.endpoint });

  await ctx.runNextStepWithNoRetryDelay(runner);
  await ctx.runNextStep(runner);

  expect(ctx.guest.turns).toHaveLength(1);
});

test('it destroys the imp of an idle task when the task closes, with no further step', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  await writeTaskControl(ctx.context, { taskID, control: 'close' });

  await waitForCondition(async () => {
    const sandboxes = await ctx.sandboxes.list(taskID);

    return sandboxes.length === 0;
  });

  expect(ctx.guest.turns).toHaveLength(1);
});

test("it compacts a started task's session under the task prompt, with its name and no persona", async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  ctx.guest.setContextSize(165_000);

  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  const prompts = ctx.guest.summaries.map((summary) => summary.systemPrompt);

  expect(prompts).toStrictEqual([
    expect.stringContaining('You are "Tide tables", a task working for'),
  ]);

  expect(prompts.join('')).not.toInclude('You are Pip.');
});

test('it counts the dollars of a session summary in the step end read of a task run that the runner prices', async () => {
  const ctx = await setupTest();

  await ctx.seed.meteredTask(3);

  const runner = await ctx.startRunner();

  ctx.guest.setContextSize(165_000);

  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  const reads = await ctx.readKinds('task.meter_read');
  const [summary] = await ctx.readKinds('model.session_summarized');

  const ends = reads.filter((read) => read.payload['reason'] === 'step_end');
  const summarized = summary?.payload['dollars'];

  invariant(typeof summarized === 'number', 'the summary holds the dollars of its tokens');

  const [first, second] = ends.map((read) => read.payload['countMicros']);

  invariant(typeof first === 'number' && typeof second === 'number', 'two steps ended');

  expect(summarized).toBeGreaterThan(0);
  expect(second - first).toBeWithin(Math.floor(summarized * 1_000_000), summarized * 1_000_000 + 2);
});

test('it commits a step whose imp fails to sleep, with no step error', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  ctx.guest.failSleep(taskID, 'the snapshot would not write');

  await ctx.runNextStep(runner);

  const errored = await ctx.readKinds('task.step_errored');
  const committed = await ctx.readKinds('task.step_committed');

  expect(errored).toStrictEqual([]);
  expect(committed).toHaveLength(1);
});

test('it destroys the imps of closed tasks, and on a later pass the one whose destroy failed', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const stuck = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const other = await ctx.seed.task({
    starter: starter.claim,
    name: 'Ferry times',
    brief: 'Find the last ferry on Sunday.',
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  ctx.guest.failNextDestroy(stuck, 'the imp would not stop');

  await writeTaskControl(ctx.context, { taskID: stuck, control: 'close' });
  await waitForCondition(() => ctx.events.includes('sandbox_runner.remove_failed'));
  await writeTaskControl(ctx.context, { taskID: other, control: 'close' });

  await waitForCondition(async () => {
    const sandboxes = await ctx.sandboxes.list(stuck);

    return sandboxes.length === 0;
  });

  await waitForCondition(async () => {
    const sandboxes = await ctx.sandboxes.list(other);

    return sandboxes.length === 0;
  });

  expect(ctx.events.filter((event) => event.startsWith('sandbox_runner.'))).toStrictEqual([
    'sandbox_runner.remove_failed',
    'sandbox_runner.task_removed',
    'sandbox_runner.task_removed',
  ]);
});

test('it destroys the imp of a disposable task once it reports, and leaves the imp of a kept task asleep', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const disposableID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    disposable: true,
  });

  const keptID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Ferry times',
    brief: 'Find the last ferry on Sunday.',
    disposable: false,
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  const asleep = await ctx.sandboxes.list(disposableID);

  for (const taskID of [disposableID, keptID]) {
    const [message] = await ctx.writeMessage(taskID, 'Send me what you have.');
    const claim = await claimTask(ctx.context, { holder: 'runner-b', leaseMs: 60_000, taskID });

    invariant(claim && message, 'the woken task has a message to read and a claim');

    await writeStepCommit(ctx.context, claim, {
      next: 'done',
      records: [],
      acknowledged: [message.sequence],
      run: { activity: 'worked', report: { summary: 'High tide is at 06:42.' } },
    });
  }

  await waitForCondition(async () => {
    const sandboxes = await ctx.sandboxes.list(disposableID);

    return sandboxes.length === 0;
  });

  const kept = await ctx.sandboxes.list(keptID);
  const closed = await ctx.readKinds('task.closed');

  expect(asleep).toHaveLength(1);
  expect(kept).toHaveLength(1);
  expect(closed.map((record) => record.thread)).toStrictEqual([disposableID]);
});

test('it logs a destroy that fails, leaves the close committed, and destroys the imp on the next pass', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  ctx.guest.failNextDestroy(taskID, 'the imp would not stop');

  await writeTaskControl(ctx.context, { taskID, control: 'close' });
  await waitForCondition(() => ctx.events.includes('sandbox_runner.remove_failed'));

  const closed = await ctx.readKinds('task.closed');

  ctx.clock.advance(60_000);

  await waitForCondition(async () => {
    const sandboxes = await ctx.sandboxes.list(taskID);

    return sandboxes.length === 0;
  });

  expect(ctx.events).toContain('sandbox.remove_failed');
  expect(closed).toHaveLength(1);
});

test("it removes the keys of an ended task's transcript before its sandbox, even when the destroy fails", async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  await seedTranscriptRecords(ctx.context, taskID);
  await seedTranscriptRecords(ctx.context, 'conversation');

  ctx.guest.failNextDestroy(taskID, 'the imp would not stop');

  await writeTaskControl(ctx.context, { taskID, control: 'close' });
  await waitForCondition(() => ctx.events.includes('sandbox_runner.remove_failed'));

  const messages = await ctx.readKinds('model.message');

  expect(messages.map((record) => [record.thread, record.erasable.status])).toStrictEqual([
    [taskID, 'shredded'],
    ['conversation', 'readable'],
  ]);
});

test('it rebuilds the session of a task whose imp is gone with the messages the task sent', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);
  await ctx.writeMessage(taskID, 'Which quay?');

  const claim = await claimTask(ctx.context, { holder: 'test-runner', leaseMs: 60_000, taskID });

  invariant(claim);

  await writeTestTaskMessage(
    ctx.context,
    {
      directory: [
        {
          taskID: 'conversation',
          name: 'Conversation',
          brief: 'Talks.',
          wakeable: true,
          speaker: 'conversation',
        },
      ],
      hopLimit: 20,
    },
    {
      from: taskID,
      to: 'conversation',
      kind: 'report',
      body: 'High tide on Saturday is at 06:42 at Bramble Quay.',
      replyTo: null,
      onBehalfOf: [],
      wake: false,
    },
  );

  await writeStepCommit(ctx.context, claim, { next: 'wait', records: [], acknowledged: [] });

  const [lost] = await ctx.sandboxes.list(taskID);

  await lost?.destroy();
  await ctx.writeMessage(taskID, 'And the low tide?');
  await ctx.runNextStep(runner);

  const rebuilt = ctx.guest.turns.at(-1);
  const input = rebuilt?.input.map((message) => message.text).join('\n') ?? '';

  expect(rebuilt?.resume).toBeNull();
  expect(input).toInclude('High tide on Saturday is at 06:42 at Bramble Quay.');
});

test("it runs a task on its chosen model's profile, through that profile's host, with its own tool list", async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: {
      model: 'second-look',
      profile: 'router-b',
      tools: ['task.list', 'task.message', 'web.fetch'],
    },
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  const [sandbox] = await ctx.sandboxes.list(taskID);

  const [turn] = ctx.guest.turns;

  expect(sandbox?.spec.grants).toStrictEqual([
    expect.objectContaining({
      host: 'router.example.test',
      env: { ANTHROPIC_AUTH_TOKEN: expect.toBeString() },
    }),
  ]);

  expect(turn?.profile).toStrictEqual({
    harness: 'agent-sdk',
    model: 'other-family-test-3',
    baseURL: 'https://router.example.test/anthropic',
    effort: 'low',
    contextTokens: null,
    cacheTTL: '5m',
    requestRewrite: null,
    authHeader: 'bearer',
  });

  expect(ctx.runs).toStrictEqual([
    {
      toolUseMetaKey: 'claudecode/toolUseId',
      runID: taskID,
      thread: taskID,
      tools: ['task.list', 'task.message', 'web.fetch', 'turn.end_silently', 'task.report'],
      skills: [],
      model: { model: 'other-family-test-3', profile: 'router-b' },
    },
  ]);
});

test("it sends a task turn to its profile's base URL with the sandbox name and the profile ID when the gateway counts", async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { model: 'second-look', profile: 'router-b', tools: ['task.list'] },
  });

  const runner = await ctx.startRunner({ gateway: buildStubModelMeter() });

  await ctx.runNextStep(runner);

  const [sandbox] = await ctx.sandboxes.list(taskID);

  const [turn] = ctx.guest.turns;

  expect(turn?.profile.baseURL).toBe(
    `https://router.example.test/anthropic/${sandbox?.id ?? ''}/router-b`,
  );
});

test('it opens the capture of a task step on the routed base URL, so the tag follows the profile ID', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { model: 'second-look', profile: 'router-b', tools: ['task.list'] },
  });

  const openCapture = mock((input: StepCaptureInput) =>
    Promise.resolve({
      baseURL: `${input.profile.baseURL}/~in.tag`,
      close: () => Promise.resolve(),
    }),
  );

  const runner = await ctx.startRunner({
    gateway: buildStubModelMeter(),
    turnInputs: { openCapture },
  });

  await ctx.runNextStep(runner);

  const [sandbox] = await ctx.sandboxes.list(taskID);

  const [turn] = ctx.guest.turns;

  expect(turn?.profile.baseURL).toBe(
    `https://router.example.test/anthropic/${sandbox?.id ?? ''}/router-b/~in.tag`,
  );
});

test('it gives a stranger no persona text and no memory item', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { model: 'second-look', profile: 'router-b', persona: 'none' },
  });

  const memory = buildStubMemory({
    pinned: [
      {
        itemID: '7c1d1f0e-5b7a-4f43-9a1e-2f0c4b8d9e11',
        version: 1,
        revision: 1,
        shortID: 'm4k2p8w1qz',
        subject: 'owner',
        text: 'Keeps bees on the allotment',
        origin: 'owner',
        source: 'owner',
        model: null,
        recordedAt: Date.UTC(2026, 9, 1),
        evidenceQuote: null,
        approval: null,
      },
    ],
    pinnedUse: { items: 1, tokens: 8, budget: 2000 },
  });

  const runner = await ctx.startRunner({ memory: () => memory });

  await ctx.runNextStep(runner);

  const [turn] = ctx.guest.turns;

  invariant(turn);

  const input = turn.input.map((message) => message.text).join('\n');

  expect(turn.systemPrompt).not.toInclude('You are Pip.');
  expect(input).not.toInclude('Keeps bees on the allotment');
  expect(input).not.toInclude('pinned-memory');
});

test('it gives another me the persona and the pinned memory', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { persona: 'default', memory: 'read' },
  });

  const memory = buildStubMemory({
    pinned: [
      {
        itemID: '7c1d1f0e-5b7a-4f43-9a1e-2f0c4b8d9e11',
        version: 1,
        revision: 1,
        shortID: 'm4k2p8w1qz',
        subject: 'owner',
        text: 'Keeps bees on the allotment',
        origin: 'owner',
        source: 'owner',
        model: null,
        recordedAt: Date.UTC(2026, 9, 1),
        evidenceQuote: null,
        approval: null,
      },
    ],
    pinnedUse: { items: 1, tokens: 8, budget: 2000 },
  });

  const runner = await ctx.startRunner({ memory: () => memory });

  await ctx.runNextStep(runner);

  const [turn] = ctx.guest.turns;
  const input = turn?.input.map((message) => message.text).join('\n') ?? '';

  expect(turn?.systemPrompt).toInclude('You are Pip.');
  expect(input).toInclude('Keeps bees on the allotment');
});

test('it places the memory index after the pinned memory in the opening of a task that reads memory', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { persona: 'default', memory: 'read' },
  });

  const memory = buildStubMemory({
    pinned: [],
    pinnedUse: { items: 0, tokens: 0, budget: 2000 },
    index: {
      text: 'Your memory index.\nAbout Robin:\n  boats (1)  [q8w2e4r6ty] canoe stored at the lake',
      items: 1,
      tokens: 30,
      budget: 3000,
    },
  });

  const runner = await ctx.startRunner({ memory: () => memory });

  await ctx.runNextStep(runner);

  const [turn] = ctx.guest.turns;
  const input = turn?.input.map((message) => message.text).join('\n') ?? '';

  expect(
    [...input.matchAll(/<system-message type="(?<type>[a-z-]+)"/gu)].map(
      (match) => match.groups?.['type'],
    ),
  ).toStrictEqual(['status', 'pinned-memory', 'memory-index']);

  expect(input).toInclude('canoe stored at the lake');
  expect(memory.readIndex).toHaveBeenCalledOnce();
});

test('it calls no memory index read for a task with no memory', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { persona: 'default', memory: 'none' },
  });

  const memory = buildStubMemory({ pinned: [], pinnedUse: { items: 0, tokens: 0, budget: 2000 } });

  const runner = await ctx.startRunner({ memory: () => memory });

  await ctx.runNextStep(runner);

  expect(memory.readIndex).not.toHaveBeenCalled();
});

test("it searches memory for the brief of a task that reads memory, on the task's first turn", async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { persona: 'default', memory: 'read' },
  });

  const memory = buildStubMemory({ pinned: [], pinnedUse: { items: 0, tokens: 0, budget: 2000 } });

  const runner = await ctx.startRunner({ memory: () => memory });

  await ctx.runNextStep(runner);

  const queries = memory.readTurnMemory.mock.calls.map(([ask]) => ask.text);

  expect(queries).toStrictEqual(['Find the high tides for Saturday.']);
});

test('it searches memory for the body of a task message to a task that reads memory', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { persona: 'default', memory: 'read' },
  });

  const memory = buildStubMemory({ pinned: [], pinnedUse: { items: 0, tokens: 0, budget: 2000 } });

  const runner = await ctx.startRunner({ memory: () => memory });

  await ctx.runNextStep(runner);
  await ctx.writeTaskMessage(taskID, 'Only the morning tide at the harbour.');
  await ctx.runNextStep(runner);

  const queries = memory.readTurnMemory.mock.calls.map(([ask]) => ask.text);

  expect(queries.at(-1)).toBe('Only the morning tide at the harbour.');
});

test('it clears every web fetch pause on a forget', async () => {
  const ctx = await setupTest();
  const runner = await ctx.startRunner();

  await runner.cleanupSessions({ itemID: 'item-bees' });

  expect(ctx.clearFetchPauses).toHaveBeenCalledOnce();
});

test('it clears every web fetch pause only after an in-flight turn of a task has ended on a forget', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { persona: 'default', memory: 'read' },
  });

  const runner = await ctx.startRunner();

  const held = Promise.withResolvers<void>();

  onTestFinished(() => {
    held.resolve();
  });

  ctx.guest.addKindReplies('worker', { text: 'Checking the tides.', gate: () => held.promise });

  const step = ctx.runNextStepWithNoRetryDelay(runner);

  await waitForCondition(() => ctx.guest.turns.length === 1);

  const clearedDuringTurn: boolean[] = [];
  let hasStepEnded = false;

  ctx.clearFetchPauses.mockImplementation(() => {
    clearedDuringTurn.push(!hasStepEnded);
  });

  const cleanup = runner.cleanupSessions({ itemID: 'item-bees' });

  const watch = (async () => {
    await step;

    hasStepEnded = true;
  })();

  await cleanup;
  await watch;

  expect(clearedDuringTurn).toStrictEqual([false]);
});

test('it purges and invalidates the session of a task that reads memory on a forget, so its next turn opens a new one', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { persona: 'default', memory: 'read' },
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);
  await runner.cleanupSessions({ itemID: 'item-bees' });
  await ctx.writeMessage(taskID, 'Only the morning tide, please.');
  await ctx.runNextStep(runner);

  const invalidated = await ctx.readKinds('model.session_invalidated');

  const [, second] = ctx.guest.turns;

  expect(invalidated.map((record) => record.thread)).toStrictEqual([taskID]);
  expect(ctx.guest.purged).toHaveLength(1);
  expect(second?.resume).toBeNull();
});

test("it shreds the summary and removes the web fetch links of a task that reads memory on a forget, and keeps another thread's links", async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { persona: 'default', memory: 'read' },
  });

  const runner = await ctx.startRunner();

  ctx.guest.setContextSize(165_000);

  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  await ctx.seed.webFetchLinks({
    sessionKey: 'session-tides',
    thread: taskID,
    urls: ['https://harbour.test/tides'],
  });

  await ctx.seed.webFetchLinks({
    sessionKey: 'session-ferry',
    thread: 'conversation',
    urls: ['https://harbour.test/ferry'],
  });

  await runner.cleanupSessions({ itemID: 'item-bees' });

  const summaries = await ctx.readKinds('model.session_summarized');

  const taskLink = await readLinkTarget(ctx.context.log, {
    sessionKey: 'session-tides',
    number: 1,
  });

  const otherLink = await readLinkTarget(ctx.context.log, {
    sessionKey: 'session-ferry',
    number: 1,
  });

  expect(summaries.map((record) => [record.thread, record.erasable.status])).toStrictEqual([
    [taskID, 'shredded'],
  ]);

  expect(taskLink).toBeNull();
  expect(otherLink).toBe('https://harbour.test/ferry');
});

test('it removes the keys of the transcript of a task that reads memory on a forget', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { persona: 'default', memory: 'read' },
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  await seedTranscriptRecords(ctx.context, taskID);

  await runner.cleanupSessions({ itemID: 'item-bees' });

  const messages = await ctx.readKinds('model.message');

  expect(messages.map((record) => [record.thread, record.erasable.status])).toStrictEqual([
    [taskID, 'shredded'],
  ]);
});

test("it keeps the keys of a task's transcript on a forget whose invalidation fails to write", async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { persona: 'default', memory: 'read' },
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  await seedTranscriptRecords(ctx.context, taskID);

  // a record sequence that is no whole number fails the invalidation record's schema
  const settled = await Promise.allSettled([runner.cleanupSessions({ recordSequence: 1.5 })]);
  const invalidated = await ctx.readKinds('model.session_invalidated');
  const messages = await ctx.readKinds('model.message');

  expect(settled).toMatchObject([{ status: 'rejected' }]);

  expect([invalidated, messages.map((record) => record.erasable.status)]).toStrictEqual([
    [],
    ['readable'],
  ]);
});

test('it runs the brief of a task that reads memory when a forget comes before its first session', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { persona: 'default', memory: 'read' },
  });

  const runner = await ctx.startRunner();

  await runner.cleanupSessions({ itemID: 'item-bees' });
  await ctx.runNextStep(runner);

  const [turn] = ctx.guest.turns;
  const input = turn?.input.map((message) => message.text).join('\n') ?? '';

  expect(input).toInclude('Find the high tides for Saturday.');
});

test('it purges the guest of a task that reads memory when a forget aborts its first turn', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { persona: 'default', memory: 'read' },
  });

  const runner = await ctx.startRunner();

  const held = Promise.withResolvers<void>();

  onTestFinished(() => {
    held.resolve();
  });

  ctx.guest.addKindReplies('worker', { text: 'Checking the tides.', gate: () => held.promise });

  const step = ctx.runNextStepWithNoRetryDelay(runner);

  await waitForCondition(() => ctx.guest.turns.length === 1);

  await runner.cleanupSessions({ itemID: 'item-bees' });

  await step;

  expect(ctx.guest.purged).toHaveLength(1);
});

test('it leaves the session of a task that reads no memory as it is on a forget', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { memory: 'none' },
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);
  await runner.cleanupSessions({ itemID: 'item-bees' });

  const invalidated = await ctx.readKinds('model.session_invalidated');

  expect(invalidated).toStrictEqual([]);
  expect(ctx.guest.purged).toStrictEqual([]);
});

test('it leaves the session of a task that reads memory as it is when a connection is forgotten', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { persona: 'default', memory: 'read' },
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);
  await runner.cleanupSessions({ connectionID: 'connection-lake' });

  const invalidated = await ctx.readKinds('model.session_invalidated');

  expect([invalidated, ctx.guest.purged]).toStrictEqual([[], []]);
});

test('it purges and invalidates the session of a task that reads no memory when a forgotten record is on its thread', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { memory: 'none' },
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  const replies = await ctx.readKinds('model.reply');

  const recordSequence = replies.find((record) => record.thread === taskID)?.sequence ?? 0;

  await runner.cleanupSessions({ recordSequence });
  await ctx.writeMessage(taskID, 'Only the morning tide, please.');
  await ctx.runNextStep(runner);

  const invalidated = await ctx.readKinds('model.session_invalidated');
  const completed = await ctx.readKinds('model.session_cleanup_completed');

  const [, second] = ctx.guest.turns;

  expect(recordSequence).toBeGreaterThan(0);

  expect(invalidated.map((record) => [record.thread, record.payload])).toStrictEqual([
    [taskID, { recordSequence }],
  ]);

  expect(completed.map((record) => [record.thread, record.payload])).toStrictEqual([
    [taskID, { recordSequence }],
  ]);

  expect(ctx.guest.purged).toHaveLength(1);
  expect(second?.resume).toBeNull();
});

test('it leaves a closed task with no sandbox and no invalidation when a forgotten record is on its thread', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { memory: 'none' },
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  const replies = await ctx.readKinds('model.reply');

  const recordSequence = replies.find((record) => record.thread === taskID)?.sequence ?? 0;

  await writeTaskControl(ctx.context, { taskID, control: 'close' });

  await runner.cleanupSessions({ recordSequence });

  await waitForCondition(async () => {
    const sandboxes = await ctx.sandboxes.list(taskID);

    return sandboxes.length === 0;
  });

  const invalidated = await ctx.readKinds('model.session_invalidated');

  expect(invalidated).toStrictEqual([]);
});

test("it removes the summary keys of a closed task's thread when a forgotten record is on that thread", async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { memory: 'none' },
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  await writeRecords(ctx.context.log, [
    {
      kind: 'model.session_summarized',
      definitions: { snapshotHash: 'sha256:test' },
      thread: taskID,
      payload: { throughSequence: 0 },
      erasable: { text: 'You found that the high tide on Saturday is at noon.' },
    },
  ]);

  const replies = await ctx.readKinds('model.reply');

  const recordSequence = replies.find((record) => record.thread === taskID)?.sequence ?? 0;

  await writeTaskControl(ctx.context, { taskID, control: 'close' });

  await runner.cleanupSessions({ recordSequence });

  const summaries = await ctx.readKinds('model.session_summarized');

  expect(summaries.map((record) => record.erasable.status)).toStrictEqual(['shredded']);
});

test('it pauses a task at its turn limit with no turn, and tells its starter in a limit notice', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { report: 'none', limits: { turns: 1, dollars: 2 } },
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);
  await ctx.writeMessage(taskID, 'Only the morning tide, please.');
  await ctx.runNextStep(runner);

  const paused = await ctx.readKinds('task.paused');
  const notices = await ctx.readKinds('task.limit_notice');

  expect(ctx.guest.turns).toHaveLength(1);
  expect(paused.map((record) => record.thread)).toStrictEqual([taskID]);

  expect(
    notices.map((record) => ({ thread: record.thread, payload: record.payload })),
  ).toStrictEqual([
    {
      thread: 'conversation',
      payload: { taskID, used: { turns: 1, dollars: 0 }, limits: { turns: 1, dollars: 2 } },
    },
  ]);
});

test('it runs the turns of a task with no limit and never pauses it', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { report: 'none', limits: { turns: null, dollars: null } },
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);
  await ctx.writeMessage(taskID, 'Only the morning tide, please.');
  await ctx.runNextStep(runner);
  await ctx.writeMessage(taskID, 'And the evening tide.');
  await ctx.runNextStep(runner);

  const [paused, notices] = await Promise.all([
    ctx.readKinds('task.paused'),
    ctx.readKinds('task.limit_notice'),
  ]);

  expect({ turns: ctx.guest.turns.length, paused, notices }).toStrictEqual({
    turns: 3,
    paused: [],
    notices: [],
  });
});

test('it runs every turn of a task that task.start started with no limit, when the config sets no default', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.startTask(starter.claim, {
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    report: 'none',
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  const run = await readOpenRun(ctx.context.log.writer.db, taskID);

  await ctx.writeMessage(taskID, 'Only the morning tide, please.');
  await ctx.runNextStep(runner);

  const [paused, notices] = await Promise.all([
    ctx.readKinds('task.paused'),
    ctx.readKinds('task.limit_notice'),
  ]);

  expect({
    limits: run?.opened.limits,
    turns: ctx.guest.turns.length,
    paused,
    notices,
  }).toStrictEqual({
    limits: { turns: null, dollars: null, calls: {} },
    turns: 2,
    paused: [],
    notices: [],
  });
});

test('it pauses a task that task.start started with no limit before its second turn, when the config default is 1 turn', async () => {
  const ctx = await setupTest({ taskRunLimits: { default: { turns: 1 } } });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.startTask(starter.claim, {
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    report: 'none',
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);
  await ctx.writeMessage(taskID, 'Only the morning tide, please.');
  await ctx.runNextStep(runner);

  const paused = await ctx.readKinds('task.paused');

  expect({
    turns: ctx.guest.turns.length,
    paused: paused.map((record) => record.thread),
  }).toStrictEqual({
    turns: 1,
    paused: [taskID],
  });
});

test('it voids the replies a dead attempt left, and runs no turn, when a step reruns after its report was asked for', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { report: 'none' },
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  const [opened] = await ctx.readKinds('task.run_opened');

  invariant(opened);

  const runID = opened.payload['runID'];

  invariant(typeof runID === 'string', 'a task run opens with a run ID');

  await writeRecords(ctx.context.log, [
    {
      kind: 'task.run_report_requested',
      definitions: ctx.context.definitions(),
      thread: taskID,
      payload: {
        taskID,
        runID,
        stepKey: `${taskID}:2`,
        reportID: 'rep0000001',
      },
      erasable: { summary: 'Done.' },
    },
    {
      kind: 'model.reply',
      definitions: ctx.context.definitions(),
      thread: taskID,
      payload: {
        model: 'claude-test-errands',
        profile: 'errands',
        messageID: 'msg_lost',
        runID: `${taskID}:2@1`,
      },
      erasable: { text: 'Lost.' },
    },
  ]);

  await ctx.writeMessage(taskID, 'Only the morning tide, please.');

  const turnsBefore = ctx.guest.turns.length;

  await ctx.runNextStep(runner);

  const [replies, voids] = await Promise.all([
    ctx.readKinds('model.reply'),
    ctx.readKinds('model.reply_voided'),
  ]);

  const lost = replies.find(
    (reply) => reply.erasable.status === 'readable' && reply.erasable.fields['text'] === 'Lost.',
  );

  invariant(lost);

  expect(ctx.guest.turns).toHaveLength(turnsBefore);

  expect(voids.map((record) => record.payload)).toStrictEqual([
    { replySequence: lost.sequence, runID: `${taskID}:2@1`, reason: 'attempt_lost' },
  ]);
});

test('it sleeps the awake imp of a task that pauses at its limit after a turn with work left', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { limits: { turns: 1, dollars: 2 } },
  });

  const runner = await ctx.startRunner();

  ctx.guest.setContextSize(165_000);

  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  const slept = await ctx.readKinds('sandbox.slept');

  expect(ctx.guest.turns).toHaveLength(1);
  expect(slept).toHaveLength(1);
});

test("it pauses a task at its dollar limit, priced on its model's profile", async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: {
      model: 'second-look',
      profile: 'router-b',
      report: 'none',
      limits: { turns: 25, dollars: 1e-6 },
    },
  });

  const runner = await ctx.startRunner();

  ctx.guest.addKindReplies('worker', {
    text: 'The morning tide is at six.',
    stopReason: 'end_turn',
    usage: {
      uncachedInputTokens: 1000,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 0,
    },
  });

  await ctx.runNextStep(runner);

  const [notice] = await ctx.readKinds('task.limit_notice');

  expect(ctx.guest.turns).toHaveLength(1);

  expect(notice?.payload).toStrictEqual({
    taskID,
    used: { turns: 1, dollars: expect.toBePositive() },
    limits: { turns: 25, dollars: 1e-6 },
  });
});

test('it errors the step of a task whose saved profile sets no prices, and runs no turn', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { model: null, profile: 'chat-direct', limits: { turns: 25, dollars: 0.5 } },
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  const errored = await ctx.readKinds('task.step_errored');

  expect(errored).toHaveLength(1);
  expect(ctx.guest.turns).toHaveLength(0);
});

test('it interrupts a task turn whose model calls reach its dollar limit, and pauses the task with the limit it reached', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: {
      model: 'second-look',
      profile: 'router-b',
      report: 'none',
      limits: { turns: 25, dollars: 0.03 },
    },
  });

  const runner = await ctx.startRunner();

  ctx.guest.addKindReplies('worker', {
    text: 'Checking the tides.',
    usage: {
      uncachedInputTokens: 10_000,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 0,
    },
    gate: () =>
      waitForCondition(() => ctx.guest.received.some((entry) => entry.frame.type === 'interrupt')),
  });

  await ctx.runNextStep(runner);

  const paused = await ctx.readKinds('task.paused');
  const [notice] = await ctx.readKinds('task.limit_notice');

  expect(paused.map((record) => record.thread)).toStrictEqual([taskID]);

  expect(notice?.payload).toStrictEqual({
    taskID,
    used: { turns: 1, dollars: 0.03 },
    limits: { turns: 25, dollars: 0.03 },
  });
});

test('it resumes the work of a task turn that its dollar limit cut short once the limit is raised, with no new message', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: {
      model: 'second-look',
      profile: 'router-b',
      limits: { turns: 25, dollars: 0.03 },
    },
  });

  const runner = await ctx.startRunner();

  ctx.guest.addKindReplies('worker', {
    text: 'Checking the tides.',
    stopReason: 'tool_use',
    usage: {
      uncachedInputTokens: 10_000,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 0,
    },
    gate: () =>
      waitForCondition(() => ctx.guest.received.some((entry) => entry.frame.type === 'interrupt')),
  });

  await ctx.runNextStep(runner);

  await writeTaskLimitRaise(ctx.context, { taskID, limits: { dollars: 1 } });

  await ctx.runNextStep(runner);

  const input =
    ctx.guest.turns
      .at(-1)
      ?.input.map((message) => message.text)
      .join('\n') ?? '';

  expect(ctx.guest.turns).toHaveLength(2);
  expect(input).toInclude('Continue the work that is not done yet.');
});

test('it continues the work of a task turn that the user interrupted and paused once the user resumes it, with no new message', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  ctx.guest.addKindReplies('worker', {
    text: 'Checking the tides.',
    stopReason: 'tool_use',
    gate: async () => {
      await writeTaskControl(ctx.context, { taskID, control: 'pause' });
      await writeTaskControl(ctx.context, { taskID, control: 'interrupt' });

      await waitForCondition(() =>
        ctx.guest.received.some((entry) => entry.frame.type === 'interrupt'),
      );
    },
  });

  await ctx.runNextStep(runner);

  await writeTaskControl(ctx.context, { taskID, control: 'resume' });

  await ctx.runNextStep(runner);

  const input =
    ctx.guest.turns
      .at(-1)
      ?.input.map((message) => message.text)
      .join('\n') ?? '';

  expect(ctx.guest.turns).toHaveLength(2);
  expect(input).toInclude('Continue the work that is not done yet.');
});

test('it runs on at once the work of a task turn that the user interrupted with no pause', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  ctx.guest.addKindReplies('worker', {
    text: 'Checking the tides.',
    stopReason: 'tool_use',
    gate: async () => {
      await writeTaskControl(ctx.context, { taskID, control: 'interrupt' });

      await waitForCondition(() =>
        ctx.guest.received.some((entry) => entry.frame.type === 'interrupt'),
      );
    },
  });

  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  const input =
    ctx.guest.turns
      .at(-1)
      ?.input.map((message) => message.text)
      .join('\n') ?? '';

  expect(ctx.guest.turns).toHaveLength(2);
  expect(input).toInclude('Continue the work that is not done yet.');
});

test('it runs a call approved while a task turn ran, in the step that continues the turn the user interrupted, and that turn reads its result', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const approval = { isPending: false, runs: 0 };

  const inStepActions: InStepActions = {
    replies: new Map(),
    probePending: () => Promise.resolve(approval.isPending),
    run: async (request) => {
      if (!approval.isPending) {
        return [];
      }

      approval.isPending = false;
      approval.runs += 1;

      await request.runCall({
        actionID: 'action-1',
        tool: 'time.now',
        input: {},
        callSequence: 1,
        actionHash: 'sha256:any',
      });

      const [result] = await writeRecords(ctx.context.log, [
        {
          kind: 'tool_result',
          definitions: ctx.context.definitions(),
          thread: taskID,
          payload: {
            callID: 'call-1',
            runID: taskID,
            toolUseID: null,
            outcome: 'result',
            actionID: 'action-1',
            sources: { text: 'owner_data' },
          },
          erasable: { result: { text: 'the high tide is at 06:12' } },
          contentSource: 'owner_data',
        },
      ]);

      const [outcome] = await writeInboxRecords(ctx.context, [
        {
          kind: 'action.outcome',
          definitions: ctx.context.definitions(),
          thread: taskID,
          payload: {
            actionID: 'action-1',
            status: 'done',
            attempt: 1,
            reason: null,
            resultSequence: result?.sequence ?? 0,
          },
          erasable: {},
        },
      ]);

      return [
        {
          outcomeSequence: outcome?.sequence ?? 0,
          reply: { result: { text: 'the high tide is at 06:12' }, images: [] },
        },
      ];
    },
  };

  const tools = buildStubToolEndpoint({
    runApproved: () =>
      Promise.resolve({ status: 'done', resultSequence: 0, result: {}, images: [] }),
  });

  const runner = await ctx.startRunner({ tools: tools.endpoint, inStepActions });

  ctx.guest.addKindReplies('worker', {
    text: 'Checking the tides.',
    stopReason: 'tool_use',
    gate: async () => {
      approval.isPending = true;

      await writeTaskControl(ctx.context, { taskID, control: 'interrupt' });

      await waitForCondition(() =>
        ctx.guest.received.some((entry) => entry.frame.type === 'interrupt'),
      );
    },
  });

  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  const input =
    ctx.guest.turns
      .at(-1)
      ?.input.map((message) => message.text)
      .join('\n') ?? '';

  expect(ctx.guest.turns).toHaveLength(2);
  expect(approval.runs).toBe(1);
  expect(input).toInclude('the high tide is at 06:12');
});

test("it drops the approved call's reply of the task a forget cleans, and keeps another task's reply with its images", async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const tides = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { memory: 'read' },
  });

  const moons = await ctx.seed.task({
    starter: starter.claim,
    name: 'Moon phases',
    brief: 'Find the full moon in March.',
    options: { memory: 'none' },
  });

  const [tidesOutcome, moonsOutcome] = await writeInboxRecords(
    ctx.context,
    [tides, moons].map((taskID) => ({
      kind: 'action.outcome',
      definitions: ctx.context.definitions(),
      thread: taskID,
      payload: { actionID: `action-${taskID}`, status: 'done', attempt: 1, reason: null },
      erasable: {},
    })),
  );

  invariant(tidesOutcome !== undefined && moonsOutcome !== undefined, 'both outcomes were written');

  const moonImage = { mediaType: 'image/png', bytes: new Uint8Array(6).fill(4) };

  const inStepActions: InStepActions = {
    replies: new Map([
      [
        tidesOutcome.sequence,
        {
          result: { text: 'the tide chart' },
          images: [{ mediaType: 'image/png', bytes: new Uint8Array(6).fill(3) }],
        },
      ],
      [moonsOutcome.sequence, { result: { text: 'the moon chart' }, images: [moonImage] }],
    ]),
    probePending: () => Promise.resolve(false),
    run: () => Promise.resolve([]),
  };

  const runner = await ctx.startRunner({ inStepActions });

  await runner.cleanupSessions({ itemID: 'item-bees' });

  expect([...inStepActions.replies]).toStrictEqual([
    [moonsOutcome.sequence, { result: { text: 'the moon chart' }, images: [moonImage] }],
  ]);
});

test('it finishes a held cleanup when a step of a cleaned task with no guard arrives during it, and starts no turn of that step before the stop', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const tides = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const listed = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  const gate = { isArmed: false };

  onTestFinished(() => {
    released.resolve();
  });

  const runner = await ctx.startRunner({
    sandboxes: {
      ...ctx.sandboxes,
      list: async (taskID) => {
        if (gate.isArmed && taskID === tides) {
          listed.resolve();

          await released.promise;
        }

        return ctx.sandboxes.list(taskID);
      },
    },
  });

  await ctx.runNextStep(runner);

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Moon phases',
    brief: 'Find the full moon in March.',
  });

  gate.isArmed = true;

  const cleanup = runner.cleanupAndHoldSessions({ resetSequence: 1 });

  await listed.promise;

  const entered = Promise.withResolvers<void>();

  const step = runNextStep(ctx.context, (input) => {
    entered.resolve();

    return runner.runStep(input);
  });

  await entered.promise;

  released.resolve();

  await cleanup;

  const turns = ctx.guest.turns.length;

  runner.stopCleanups();

  await Promise.allSettled([step]);

  expect(turns).toBe(1);
});

test('it keeps awake the imp of a task whose turn the user interrupted with no pause', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  ctx.guest.addKindReplies('worker', {
    text: 'Checking the tides.',
    stopReason: 'tool_use',
    gate: async () => {
      await writeTaskControl(ctx.context, { taskID, control: 'interrupt' });

      await waitForCondition(() =>
        ctx.guest.received.some((entry) => entry.frame.type === 'interrupt'),
      );
    },
  });

  await ctx.runNextStep(runner);

  const slept = await ctx.readKinds('sandbox.slept');

  expect(slept).toStrictEqual([]);
});

test('it sleeps the imp of a task whose turn the user interrupted and paused', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  ctx.guest.addKindReplies('worker', {
    text: 'Checking the tides.',
    stopReason: 'tool_use',
    gate: async () => {
      await writeTaskControl(ctx.context, { taskID, control: 'pause' });
      await writeTaskControl(ctx.context, { taskID, control: 'interrupt' });

      await waitForCondition(() =>
        ctx.guest.received.some((entry) => entry.frame.type === 'interrupt'),
      );
    },
  });

  await ctx.runNextStep(runner);

  const slept = await ctx.readKinds('sandbox.slept');

  expect(slept).toHaveLength(1);
});

test('it starts the next turn of an interrupted task from a message that arrived before the resume, with no continue note', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  ctx.guest.addKindReplies('worker', {
    text: 'Checking the tides.',
    stopReason: 'tool_use',
    gate: async () => {
      await writeTaskControl(ctx.context, { taskID, control: 'pause' });
      await writeTaskControl(ctx.context, { taskID, control: 'interrupt' });

      await waitForCondition(() =>
        ctx.guest.received.some((entry) => entry.frame.type === 'interrupt'),
      );
    },
  });

  await ctx.runNextStep(runner);
  await ctx.writeMessage(taskID, 'Skip Saturday, check Sunday instead.');

  await writeTaskControl(ctx.context, { taskID, control: 'resume' });

  await ctx.runNextStep(runner);

  const input =
    ctx.guest.turns
      .at(-1)
      ?.input.map((message) => message.text)
      .join('\n') ?? '';

  expect(input).toSatisfy(
    (text: string) =>
      text.includes('Skip Saturday, check Sunday instead.') &&
      !text.includes('Continue the work that is not done yet.'),
  );
});

test('it leaves waiting after its compaction a task whose turn ended before end_turn with no interrupt', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  ctx.guest.setContextSize(165_000);
  ctx.guest.addKindReplies('worker', { text: 'Checking the tides.', stopReason: 'tool_use' });

  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  expect(ctx.runNextStep(runner)).rejects.toThrow('no task had work to claim');
});

test('it continues the cut work of a task whose interrupted turn passed the compaction threshold, in the session after the summary', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  ctx.guest.setContextSize(165_000);

  ctx.guest.addKindReplies('worker', {
    text: 'Checking the tides.',
    stopReason: 'tool_use',
    gate: async () => {
      await writeTaskControl(ctx.context, { taskID, control: 'pause' });
      await writeTaskControl(ctx.context, { taskID, control: 'interrupt' });

      await waitForCondition(() =>
        ctx.guest.received.some((entry) => entry.frame.type === 'interrupt'),
      );
    },
  });

  await ctx.runNextStep(runner);

  await writeTaskControl(ctx.context, { taskID, control: 'resume' });

  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  const input =
    ctx.guest.turns
      .at(-1)
      ?.input.map((message) => message.text)
      .join('\n') ?? '';

  expect(ctx.guest.summaries).toHaveLength(1);
  expect(ctx.guest.turns).toHaveLength(2);
  expect(input).toInclude('Continue the work that is not done yet.');
});

test('it keeps the cut work of a task whose continuing turn passed the context window, and continues it after the summary', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  ctx.guest.addKindReplies(
    'worker',
    {
      text: 'Checking the tides.',
      stopReason: 'tool_use',
      gate: async () => {
        await writeTaskControl(ctx.context, { taskID, control: 'pause' });
        await writeTaskControl(ctx.context, { taskID, control: 'interrupt' });

        await waitForCondition(() =>
          ctx.guest.received.some((entry) => entry.frame.type === 'interrupt'),
        );
      },
    },
    { overflow: 'prompt_too_long' },
  );

  await ctx.runNextStep(runner);

  await writeTaskControl(ctx.context, { taskID, control: 'resume' });

  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  const input =
    ctx.guest.turns
      .at(-1)
      ?.input.map((message) => message.text)
      .join('\n') ?? '';

  expect(ctx.guest.summaries).toHaveLength(1);
  expect(input).toInclude('Continue the work that is not done yet.');
});

test('it leaves the conversation waiting after the user interrupts its turn, with no new message', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner();

  ctx.guest.addKindReplies('conversation', {
    text: 'Let me look up the tides.',
    stopReason: 'tool_use',
    gate: async () => {
      await writeTaskControl(ctx.context, { taskID: 'conversation', control: 'interrupt' });

      await waitForCondition(() =>
        ctx.guest.received.some((entry) => entry.frame.type === 'interrupt'),
      );
    },
  });

  await ctx.writeMessage('conversation', 'When is high tide on Saturday?');
  await ctx.runNextStep(runner);

  expect(ctx.runNextStep(runner)).rejects.toThrow('no task had work to claim');
});

test('it leaves waiting after a raise a task whose turn finished its work at its dollar limit', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: {
      model: 'second-look',
      profile: 'router-b',
      limits: { turns: 25, dollars: 0.03 },
    },
  });

  const runner = await ctx.startRunner();

  ctx.guest.addKindReplies('worker', {
    text: 'The high tide is at 14:10.',
    stopReason: 'end_turn',
    usage: {
      uncachedInputTokens: 10_000,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 0,
    },
    gate: () =>
      waitForCondition(() => ctx.guest.received.some((entry) => entry.frame.type === 'interrupt')),
  });

  await ctx.runNextStep(runner);

  const raised = await writeTaskLimitRaise(ctx.context, { taskID, limits: { dollars: 1 } });

  expect(raised).toStrictEqual({
    status: 'raised',
    state: 'waiting',
    isPauseRequested: false,
    limits: { turns: 25, dollars: 1 },
    sandboxLimit: null,
  });
});

test('it interrupts a task turn on the call that reaches its dollar limit with the spend of its earlier turns', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: {
      model: 'second-look',
      profile: 'router-b',
      report: 'none',
      limits: { turns: 25, dollars: 0.03 },
    },
  });

  const runner = await ctx.startRunner();

  ctx.guest.addKindReplies('worker', {
    text: 'The morning tide is at six.',
    stopReason: 'end_turn',
    usage: {
      uncachedInputTokens: 3334,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 0,
    },
  });

  await ctx.runNextStep(runner);

  ctx.guest.addKindReplies('worker', {
    text: 'Checking the evening tide.',
    usage: {
      uncachedInputTokens: 9990,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 0,
    },
    gate: () =>
      waitForCondition(() => ctx.guest.received.some((entry) => entry.frame.type === 'interrupt')),
  });

  await ctx.writeMessage(taskID, 'And the evening tide?');
  await ctx.runNextStep(runner);

  const [notice] = await ctx.readKinds('task.limit_notice');

  expect(notice?.payload).toStrictEqual({
    taskID,
    used: { turns: 2, dollars: expect.toBeWithin(0.039, 0.041) },
    limits: { turns: 25, dollars: 0.03 },
  });
});

test('it pauses a task whose guest fails after its calls reach the dollar limit, so no retry spends again', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: {
      model: 'second-look',
      profile: 'router-b',
      report: 'none',
      limits: { turns: 25, dollars: 0.03 },
    },
  });

  const runner = await ctx.startRunner();

  ctx.guest.addKindReplies('worker', {
    failure: 'the guest lost its model stream',
    usage: {
      uncachedInputTokens: 10_000,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 0,
    },
  });

  await ctx.runNextStepWithNoRetryDelay(runner);
  await ctx.runNextStep(runner);

  const paused = await ctx.readKinds('task.paused');
  const [notice] = await ctx.readKinds('task.limit_notice');
  const errored = await ctx.readKinds('task.step_errored');

  expect(paused.map((record) => record.thread)).toStrictEqual([taskID]);

  expect(notice?.payload).toStrictEqual({
    taskID,
    used: { turns: 0, dollars: 0.03 },
    limits: { turns: 25, dollars: 0.03 },
  });

  expect(ctx.guest.turns).toHaveLength(1);
  expect(errored.map((record) => record.thread)).toStrictEqual([taskID]);
});

test("it gives the retry of a failed turn only the dollars that the turn's spend and a raise leave", async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: {
      model: 'second-look',
      profile: 'router-b',
      report: 'none',
      limits: { turns: 25, dollars: 0.03 },
    },
  });

  const runner = await ctx.startRunner();

  ctx.guest.addKindReplies(
    'worker',
    {
      failure: 'the guest lost its model stream',
      usage: {
        uncachedInputTokens: 10_000,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 0,
      },
    },
    {
      text: 'Checking the tides.',
      usage: {
        uncachedInputTokens: 4000,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 0,
      },
    },
  );

  await ctx.runNextStepWithNoRetryDelay(runner);
  await ctx.runNextStep(runner);

  await writeTaskLimitRaise(ctx.context, { taskID, limits: { dollars: 0.04 } });

  await ctx.runNextStep(runner);

  const notices = await ctx.readKinds('task.limit_notice');

  const [failed, retried] = notices.map(
    (notice) => taskLimitNoticeCodec.decode(notice.payload).used,
  );

  expect(failed).toStrictEqual({ turns: 0, dollars: 0.03 });
  expect(retried?.turns).toBe(1);
  expect(retried?.dollars).toBeCloseTo(0.042, 10);
});

test('it interrupts the retry of a turn whose guest failed below the dollar limit once the retry spends what the failed turn left', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: {
      model: 'second-look',
      profile: 'router-b',
      report: 'none',
      limits: { turns: 25, dollars: 0.04 },
    },
  });

  const runner = await ctx.startRunner();

  ctx.guest.addKindReplies(
    'worker',
    {
      failure: 'the guest lost its model stream',
      usage: {
        uncachedInputTokens: 10_000,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 0,
      },
    },
    {
      text: 'Checking the harbour charts.',
      usage: {
        uncachedInputTokens: 3400,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 0,
      },
    },
  );

  await ctx.runNextStepWithNoRetryDelay(runner);
  await ctx.runNextStep(runner);

  const [notice] = await ctx.readKinds('task.limit_notice');

  expect(notice?.payload).toStrictEqual({
    taskID,
    used: { turns: 1, dollars: expect.toBeWithin(0.04, 0.041) },
    limits: { turns: 25, dollars: 0.04 },
  });
});

test('it counts the spend of a task turn whose commit lost its lease to another runner', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: {
      model: 'second-look',
      profile: 'router-b',
      limits: { turns: 25, dollars: 1 },
    },
  });

  const runner = await ctx.startRunner();

  ctx.guest.addKindReplies('worker', {
    text: 'Checking the tides.',
    usage: {
      uncachedInputTokens: 10_000,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 0,
    },
  });

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000, taskID });

  invariant(claim !== null, 'the started task is ready to claim');

  const taken: { holder: string | null } = { holder: null };

  await runTaskStep(ctx.context, claim, {
    runStep: async (input) => {
      const result = await runner.runStep(input);

      ctx.clock.advance(60_000);

      const retaken = await claimTask(ctx.context, {
        holder: 'runner-b',
        leaseMs: 60_000,
        taskID,
      });

      taken.holder = retaken?.lease.holder ?? null;

      return result;
    },
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const run = await readOpenRun(ctx.context.log.writer.db, taskID);

  invariant(run !== null, 'the lost lease left the task run open');

  const usage = await readRunUsage(ctx.context, run);

  expect(taken.holder).toBe('runner-b');
  expect(usage.used).toStrictEqual({ turns: 0, dollars: 0.03 });
});

test('it counts once the spend of a task turn at its dollar limit whose commit lost its lease after its pause', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: {
      model: 'second-look',
      profile: 'router-b',
      limits: { turns: 25, dollars: 0.03 },
    },
  });

  const runner = await ctx.startRunner();

  ctx.guest.addKindReplies('worker', {
    text: 'Checking the tides.',
    usage: {
      uncachedInputTokens: 10_000,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 0,
    },
    gate: () =>
      waitForCondition(() => ctx.guest.received.some((entry) => entry.frame.type === 'interrupt')),
  });

  const claim = await claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000, taskID });

  invariant(claim !== null, 'the started task is ready to claim');

  await runTaskStep(ctx.context, claim, {
    runStep: async (input) => {
      const result = await runner.runStep(input);

      ctx.clock.advance(60_000);

      return result;
    },
    leaseMs: 60_000,
    logger: () => {},
    maxStepErrors: 3,
    retryDelayMs: 30_000,
    maxRetryDelayMs: 300_000,
  });

  const run = await readOpenRun(ctx.context.log.writer.db, taskID);

  invariant(run !== null, 'the lost lease left the task run open');

  const usage = await readRunUsage(ctx.context, run);

  expect(usage.used).toStrictEqual({ turns: 0, dollars: 0.03 });
});

test('it caps each task turn at 100 model calls', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  expect(ctx.guest.turns[0]?.limits).toStrictEqual({
    modelCalls: 100,
    toolCallWaitMs: 900_000,
  });
});

test('it sleeps the imp of a task whose turn reached its dollar limit with work left', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: {
      model: 'second-look',
      profile: 'router-b',
      limits: { turns: 25, dollars: 0.03 },
    },
  });

  const runner = await ctx.startRunner();

  ctx.guest.setContextSize(165_000);

  ctx.guest.addKindReplies('worker', {
    text: 'Checking the tides.',
    usage: {
      uncachedInputTokens: 10_000,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 0,
    },
  });

  await ctx.runNextStep(runner);

  const slept = await ctx.readKinds('sandbox.slept');

  expect(slept).toHaveLength(1);
});

test('it writes one limit record per limit end, and the record of a carried task run holds the use and totals of the whole piece of work', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { limits: { turns: 1, dollars: 2 } },
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);
  await ctx.writeMessage(taskID, 'Only the morning tide, please.');
  await ctx.runNextStep(runner);

  await writeTaskLimitRaise(ctx.context, { taskID, limits: { turns: 2 } });

  await ctx.runNextStep(runner);
  await ctx.writeMessage(taskID, 'And the evening tide.');
  await ctx.runNextStep(runner);

  const reached = await ctx.readKinds('task.limit_reached');

  expect(ctx.guest.turns).toHaveLength(2);

  expect(reached.map((record) => record.payload)).toStrictEqual([
    {
      taskID,
      stepKey: `${taskID}:2`,
      used: { turns: 1, dollars: 0 },
      limits: { turns: 1, dollars: 2 },
    },
    {
      taskID,
      stepKey: `${taskID}:4`,
      used: { turns: 2, dollars: 0 },
      limits: { turns: 2, dollars: 2 },
    },
  ]);
});

test('it runs the next turn of a task paused at its turn limit once the limit is raised', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { limits: { turns: 1, dollars: 2 } },
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);
  await ctx.writeMessage(taskID, 'Only the morning tide, please.');
  await ctx.runNextStep(runner);

  await writeTaskLimitRaise(ctx.context, { taskID, limits: { turns: 2 } });

  await ctx.runNextStep(runner);

  const input =
    ctx.guest.turns
      .at(-1)
      ?.input.map((message) => message.text)
      .join('\n') ?? '';

  expect(ctx.guest.turns).toHaveLength(2);
  expect(input).toInclude('Only the morning tide, please.');
});

test('it runs a definition task that names no model on the profile of the model role task', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-1');

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  expect(ctx.runs.map((run) => run.model)).toStrictEqual([
    { model: 'claude-test-errands', profile: 'errands' },
  ]);
});

test('it runs a definition task on the profile of the selectable model its version names', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { model: 'second-look' },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-2');

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  expect(ctx.runs.map((run) => run.model)).toStrictEqual([
    { model: 'other-family-test-3', profile: 'router-b' },
  ]);
});

test('it starts the tool list of a definition task from the version its task run pins', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { tools: ['task.list'] },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-3');

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  expect(ctx.runs.map((run) => run.tools)).toStrictEqual([
    ['task.list', 'turn.end_silently', 'task.report'],
  ]);
});

test('it gives a definition task that lists skills the skill tools that read, its list, a pin of the list and the catalog', async () => {
  const ctx = await setupTest();

  const joined: { thread: string; list: readonly string[] }[] = [];

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { tools: ['task.list'], skills: ['tide-tables'] },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-skills');

  const runner = await ctx.startRunner({
    skills: {
      join: (input) => {
        joined.push(input);

        return Promise.resolve();
      },
      readCatalog: (input) => Promise.resolve(`<skills>${input.list.join(', ')}</skills>`),
    },
  });

  await ctx.runNextStep(runner);

  expect(ctx.runs.map((run) => ({ tools: run.tools, skills: run.skills }))).toStrictEqual([
    {
      tools: [
        'task.list',
        'skill.read',
        'skill.reload',
        'skill.reload_all',
        'code.run',
        'turn.end_silently',
        'task.report',
      ],
      skills: ['tide-tables'],
    },
  ]);

  expect(joined).toStrictEqual([{ thread: taskID, list: ['tide-tables'] }]);
  expect(ctx.guest.turns[0]?.systemPrompt).toInclude('<skills>tide-tables</skills>');
});

test.each(['code.run', 'mcp__nixie__code_run'])(
  'it leaves a mount tool that is off out of a definition task that lists skills and names it as %s',
  async (listed) => {
    const ctx = await setupTest();

    const taskID = await ctx.writeDefinitionTask({
      definitionID: 'water-the-tomatoes',
      definitionHash: 'hash-1',
      version: { tools: ['task.list', listed], skills: ['tide-tables'] },
    });

    await ctx.writeFire(taskID, 'hash-1', 'fire-mount-off');

    const runner = await ctx.startRunner({ skillMountTools: [], skillMountToolsOff: ['code.run'] });

    await ctx.runNextStep(runner);

    expect(ctx.runs.map((run) => run.tools)).toStrictEqual([
      [
        'task.list',
        'skill.read',
        'skill.reload',
        'skill.reload_all',
        'turn.end_silently',
        'task.report',
      ],
    ]);
  },
);

test('it gives a definition task that lists no skill no skill tool, no catalog and an empty skill list', async () => {
  const ctx = await setupTest();

  const joined: unknown[] = [];

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { tools: ['task.list'] },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-no-skills');

  const runner = await ctx.startRunner({
    skills: {
      join: (input) => {
        joined.push(input);

        return Promise.resolve();
      },
      readCatalog: () => Promise.resolve('<skills>unexpected</skills>'),
    },
  });

  await ctx.runNextStep(runner);

  expect(ctx.runs.map((run) => ({ tools: run.tools, skills: run.skills }))).toStrictEqual([
    { tools: ['task.list', 'turn.end_silently', 'task.report'], skills: [] },
  ]);

  expect(joined).toStrictEqual([]);
  expect(ctx.guest.turns[0]?.systemPrompt).not.toInclude('<skills>');
});

test('it gives a started task whose start named a skill the skill tools that read, its list, a pin of the list and the catalog', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const joined: { thread: string; list: readonly string[] }[] = [];

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Fresh reader',
    brief: 'Read the tide-tables skill and report what it tells you to do.',
    options: { persona: 'none', memory: 'none', tools: ['task.list'], skills: ['tide-tables'] },
  });

  const runner = await ctx.startRunner({
    skills: {
      join: (input) => {
        joined.push(input);

        return Promise.resolve();
      },
      readCatalog: (input) => Promise.resolve(`<skills>${input.list.join(', ')}</skills>`),
    },
  });

  await ctx.runNextStep(runner);

  expect(ctx.runs.map((run) => ({ tools: run.tools, skills: run.skills }))).toStrictEqual([
    {
      tools: [
        'task.list',
        'skill.read',
        'skill.reload',
        'skill.reload_all',
        'code.run',
        'turn.end_silently',
        'task.report',
      ],
      skills: ['tide-tables'],
    },
  ]);

  expect(joined).toStrictEqual([{ thread: taskID, list: ['tide-tables'] }]);
  expect(ctx.guest.turns[0]?.systemPrompt).toInclude('<skills>tide-tables</skills>');
});

test('it gives a started task whose start named no skill no skill tool, no pin and no catalog', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  const joined: unknown[] = [];

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { tools: ['task.list'] },
  });

  const runner = await ctx.startRunner({
    skills: {
      join: (input) => {
        joined.push(input);

        return Promise.resolve();
      },
      readCatalog: () => Promise.resolve('<skills>unexpected</skills>'),
    },
  });

  await ctx.runNextStep(runner);

  expect(ctx.runs.map((run) => ({ tools: run.tools, skills: run.skills }))).toStrictEqual([
    { tools: ['task.list', 'turn.end_silently', 'task.report'], skills: [] },
  ]);

  expect(joined).toStrictEqual([]);
  expect(ctx.guest.turns[0]?.systemPrompt).not.toInclude('<skills>');
});

test("it starts a definition task's tool run with the pins of the version its task run pins", async () => {
  const ctx = await setupTest();

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: {
      tools: ['task.list', 'gmail.search'],
      connections: { 'gmail.search': ['k3x9m2p7qa'] },
    },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-pins');

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  expect(ctx.runs.map((run) => run.connectionPins)).toStrictEqual([
    { 'gmail.search': ['k3x9m2p7qa'] },
  ]);
});

test('it starts a definition task whose version pins nothing with no pins on its tool run', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { tools: ['task.list'] },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-no-pins');

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  expect(ctx.runs.map((run) => run.connectionPins)).toStrictEqual([undefined]);
});

test('it adds the memory tools that only read to the tool list of a definition task with memory read', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { memory: 'read', tools: ['task.list', 'memory.recall'] },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-3');

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  expect(ctx.runs.map((run) => run.tools)).toStrictEqual([
    ['task.list', 'memory.recall', 'moment.find', 'turn.end_silently', 'task.report'],
  ]);
});

test('it adds the read tools and the self-note write tools to a definition task with self notes, and marks its run granted', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'tidy-the-notes',
    definitionHash: 'hash-1',
    version: { memory: 'self_notes', tools: ['task.list'] },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-3');

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  expect(ctx.runs).toMatchObject([
    {
      tools: [
        'task.list',
        'memory.recall',
        'moment.find',
        'memory.remember',
        'memory.edit',
        'memory.retopic',
        'memory.retire',
        'turn.end_silently',
        'task.report',
      ],
      hasSelfNoteGrant: true,
      selfNoteOnlyTools: ['memory.remember', 'memory.edit', 'memory.retopic', 'memory.retire'],
    },
  ]);
});

test('it leaves the run of a started task ungranted, whatever memory its stored options hold', async () => {
  const ctx = await setupTest();
  const starter = await ctx.seed.conversationStep();

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tidy the notes',
    brief: 'Merge the duplicate notes about yourself.',
    options: { persona: 'default', memory: 'self_notes' },
  });

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  expect(ctx.runs.map((run) => 'hasSelfNoteGrant' in run)).toStrictEqual([false]);
});

test('it keeps a memory write tool that the list of a definition task with self notes names, as it does at memory read', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'tidy-the-notes',
    definitionHash: 'hash-1',
    version: { memory: 'self_notes', tools: ['task.list', 'memory.set_fold', 'memory.edit'] },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-3');

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  expect(ctx.runs.map((run) => run.tools)).toStrictEqual([
    [
      'task.list',
      'memory.set_fold',
      'memory.edit',
      'memory.recall',
      'moment.find',
      'memory.remember',
      'memory.retopic',
      'memory.retire',
      'turn.end_silently',
      'task.report',
    ],
  ]);
});

test('it limits to self-notes the self-note tools that only the grant gives a definition task', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'tidy-the-notes',
    definitionHash: 'hash-1',
    version: { memory: 'self_notes', tools: ['task.list', 'memory.set_fold', 'memory.edit'] },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-3');

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  expect(ctx.runs.map((run) => run.selfNoteOnlyTools)).toStrictEqual([
    ['memory.remember', 'memory.retopic', 'memory.retire'],
  ]);
});

test('it leaves the run of a definition task with memory read ungranted', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { memory: 'read', tools: ['task.list'] },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-3');

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  expect(ctx.runs.map((run) => 'hasSelfNoteGrant' in run)).toStrictEqual([false]);
});

test('it starts a new endpoint for a task run that pins another version of a definition task', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { tools: ['task.list'] },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-4');

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-2',
    version: { tools: ['task.list', 'task.message'] },
  });

  await ctx.writeFire(taskID, 'hash-2', 'fire-5');
  await ctx.runNextStep(runner);

  expect(ctx.runs.map((run) => run.tools)).toStrictEqual([
    ['task.list', 'turn.end_silently', 'task.report'],
    ['task.list', 'task.message', 'turn.end_silently', 'task.report'],
  ]);
});

test('it opens a fresh session at each task run of a definition task with a fresh context', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { context: 'fresh' },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-6');

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);
  await ctx.writeFire(taskID, 'hash-1', 'fire-7');
  await ctx.runNextStep(runner);

  const opened = await ctx.readKinds('model.session_opened');

  expect(opened.map((record) => record.payload['kind'])).toStrictEqual(['first', 'first']);
});

test("it opens a new transcript at each task run of a definition task with a fresh context on the loop harness, and sends none of the last run's messages", async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { context: 'fresh' },
  });

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('The tomatoes are watered.') },
    { kind: 'answer', answer: buildMockLoopAnswer('The beans are watered.') },
  ]);

  const runner = await ctx.startRunner({
    loop: { startGuest: scripted.startGuest, unansweredLimit: 3, expireAfterMs: 365 * 86_400_000 },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-6');
  await ctx.runNextStep(runner);
  await ctx.writeFire(taskID, 'hash-1', 'fire-7');
  await ctx.runNextStep(runner);

  const opened = await ctx.readKinds('model.transcript_opened');

  const requests = scripted.sent.filter((frame) => frame.type === 'request');

  expect({
    openings: opened.filter((record) => record.thread === taskID).length,
    requests: requests.length,
    isFirstAnswerSentAgain: JSON.stringify(requests[1]?.input).includes('tomatoes are watered'),
  }).toStrictEqual({ openings: 2, requests: 2, isFirstAnswerSentAgain: false });
});

test('it resumes the session of the last task run of a definition task with a continuing context', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { context: 'continuing' },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-8');

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);
  await ctx.writeFire(taskID, 'hash-1', 'fire-9');
  await ctx.runNextStep(runner);

  const opened = await ctx.readKinds('model.session_opened');

  expect(opened.map((record) => record.payload['kind'])).toStrictEqual(['first']);
});

test('it gives the first turn of a definition task run the time the definition was first enabled and the start of the run', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-1');

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  const [enabled] = await ctx.readKinds('task.definition_set');
  const [opened] = await ctx.readKinds('task.run_opened');

  const input = ctx.guest.turns[0]?.input.map((message) => message.text).join('\n') ?? '';

  invariant(enabled && opened, 'the definition is enabled and its task run opened');

  expect(input).toInclude(
    `<input name="since">Your previous run started at ${enabled.recordedAt.toISOString()}. This run started at ${opened.recordedAt.toISOString()}. Read messages from the first time up to the second.</input>`,
  );
});

test('it renders the since block once in the rebuilt session of a definition task run, and in no resumed turn', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    policy: { wakeable: true },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-1');

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);
  await ctx.writeLegacyOpening(taskID);
  await ctx.writeMessage(taskID, 'Only the morning tide, please.');
  await ctx.runNextStep(runner);
  await ctx.writeMessage(taskID, 'And the evening one.');
  await ctx.runNextStep(runner);

  const [first, rebuilt, resumed] = ctx.guest.turns.map((turn) =>
    turn.input.map((message) => message.text).join('\n'),
  );

  expect(rebuilt?.split('<input name="since">')).toHaveLength(2);
  expect(rebuilt).toInclude(first?.match(/<input name="since">.*<\/input>/u)?.[0] ?? 'no block');
  expect(resumed).not.toInclude('<input name="since">');
});

test('it renders no since block at the first turn of a carried definition task run, which resumes the session that holds it', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { model: 'second-look' },
    policy: { limits: { turns: 25, dollars: 0.03, calls: {} } },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-1');

  const runner = await ctx.startRunner();

  ctx.guest.addKindReplies('worker', {
    text: 'Checking the soil.',
    stopReason: 'tool_use',
    usage: {
      uncachedInputTokens: 10_000,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 0,
    },
    gate: () =>
      waitForCondition(() => ctx.guest.received.some((entry) => entry.frame.type === 'interrupt')),
  });

  await ctx.runNextStep(runner);

  await writeTaskLimitRaise(ctx.context, { taskID, limits: { dollars: 1 } });

  await ctx.runNextStep(runner);

  const opened = await ctx.readKinds('task.run_opened');

  const [first, carried] = ctx.guest.turns;
  const firstInput = first?.input.map((message) => message.text).join('\n') ?? '';
  const carriedInput = carried?.input.map((message) => message.text).join('\n') ?? '';

  expect(opened.map((record) => record.payload['origin'])).toStrictEqual([
    { kind: 'trigger', sequence: expect.any(Number) },
    { kind: 'raise', sequence: expect.any(Number) },
  ]);

  expect(carried?.resume?.sessionID).toBeString();
  expect(firstInput).toInclude('<input name="since">');
  expect(firstInput).toInclude('<task-message id="');
  expect(carriedInput).not.toInclude('<input name="since">');
  expect(carriedInput).not.toInclude('<task-message id="');
});

test("it sends no text for the fire that opens a definition task run, marks the fire read, and renders the run's blocks and brief", async () => {
  const ctx = await setupTest();

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { name: 'Water the tomatoes', brief: 'Check the soil and water what is dry.' },
  });

  const fire = await ctx.writeFire(taskID, 'hash-1', 'fire-1');
  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  const input = ctx.guest.turns[0]?.input.map((message) => message.text).join('\n') ?? '';

  const progress = await readTestTaskProgress(ctx.context, taskID);
  const [briefID] = await ctx.readBriefIDs();

  expect(input).not.toInclude('trigger.fired');
  expect(input).toInclude('<input name="trigger">');

  expect(input).toInclude(
    `<task-message id="${String(briefID)}" from="task definition: Water the tomatoes" kind="request"`,
  );

  expect(input).toMatch(/\nCheck the soil and water what is dry\.\n<\/task-message fence="\w+">$/u);
  expect(progress.readCursor).toBeGreaterThanOrEqual(fire);
});

test("it renders a message that waits behind a fire, and marks both read, in the first turn of a definition task run's session", async () => {
  const ctx = await setupTest();

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { name: 'Water the tomatoes', brief: 'Check the soil and water what is dry.' },
    policy: { wakeable: true },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-1');

  const [message] = await ctx.writeMessage(taskID, 'Skip the front bed.');
  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);

  const input = ctx.guest.turns[0]?.input.map((entry) => entry.text).join('\n') ?? '';

  const progress = await readTestTaskProgress(ctx.context, taskID);

  expect(input).not.toInclude('trigger.fired');
  expect(input.indexOf('Check the soil')).toBeLessThan(input.indexOf('Skip the front bed.'));
  expect(progress.readCursor).toBeGreaterThanOrEqual(message?.sequence ?? Infinity);
});

test('it renders the brief of a definition task run once, last in the preamble, before the message that opened it, and renders the same brief ID on the rerun of its first step', async () => {
  const ctx = await setupTest();

  const failing = buildStubToolEndpoint({ failedStarts: 1 });

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { name: 'Water the tomatoes', brief: 'Check the soil and water what is dry.' },
    policy: { wakeable: true },
  });

  await ctx.writeMessage(taskID, 'Start with the greenhouse.');

  const runner = await ctx.startRunner({ tools: failing.endpoint });

  await ctx.runNextStepWithNoRetryDelay(runner);
  await ctx.runNextStep(runner);

  const [briefID] = await ctx.readBriefIDs();

  const input = ctx.guest.turns[0]?.input.map((entry) => entry.text).join('\n') ?? '';

  expect(ctx.guest.turns).toHaveLength(1);
  expect(input.split('<task-message id="')).toHaveLength(2);
  expect(input).toInclude(`<task-message id="${String(briefID)}"`);
  expect(input.indexOf('Check the soil')).toBeLessThan(input.indexOf('Start with the greenhouse.'));
});

test('it pins the brief and the run blocks of an open definition task run in the opening of its rebuilt session, and leaves the preamble none', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { name: 'Water the tomatoes', brief: 'Check the soil and water what is dry.' },
    policy: { wakeable: true },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-1');

  const runner = await ctx.startRunner();

  await ctx.runNextStep(runner);
  await ctx.writeLegacyOpening(taskID);
  await ctx.writeMessage(taskID, 'Only the morning round, please.');
  await ctx.runNextStep(runner);

  const [briefID] = await ctx.readBriefIDs();

  const rebuilt = ctx.guest.turns[1]?.input.map((entry) => entry.text).join('\n') ?? '';
  const preambleOnly = rebuilt.slice(rebuilt.lastIndexOf('Only the morning round, please.'));

  expect(rebuilt.split('<input name="trigger">')).toHaveLength(2);
  expect(rebuilt.split(`<task-message id="${String(briefID)}"`)).toHaveLength(2);

  expect(rebuilt.indexOf('<input name="trigger">')).toBeLessThan(
    rebuilt.indexOf('<task-message id="'),
  );

  expect(preambleOnly).not.toInclude('<input name=');
});

test('it pins in the opening of a rebuilt session the brief ID that a carried definition task run copies from the run it carries', async () => {
  const ctx = await setupTest();

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'water-the-tomatoes',
    definitionHash: 'hash-1',
    version: { model: 'second-look', brief: 'Check the soil and water what is dry.' },
    policy: { limits: { turns: 25, dollars: 0.03, calls: {} }, wakeable: true },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-1');

  const runner = await ctx.startRunner();

  ctx.guest.addKindReplies('worker', {
    text: 'Checking the soil.',
    stopReason: 'tool_use',
    usage: {
      uncachedInputTokens: 10_000,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 0,
    },
    gate: () =>
      waitForCondition(() => ctx.guest.received.some((entry) => entry.frame.type === 'interrupt')),
  });

  await ctx.runNextStep(runner);

  await writeTaskLimitRaise(ctx.context, { taskID, limits: { dollars: 1 } });

  await ctx.runNextStep(runner);
  await ctx.writeLegacyOpening(taskID);
  await ctx.writeMessage(taskID, 'Only the morning round, please.');
  await ctx.runNextStep(runner);

  const briefIDs = await ctx.readBriefIDs();

  const rebuilt =
    ctx.guest.turns
      .at(-1)
      ?.input.map((entry) => entry.text)
      .join('\n') ?? '';

  expect(briefIDs).toHaveLength(2);
  expect(briefIDs[1]).toBe(briefIDs[0]);
  expect(rebuilt).toInclude(`<task-message id="${String(briefIDs[0])}"`);
});

test('it counts the dollars of a task run as the count of its sandbox less its count at the start, and sets its ledger row with each read', async () => {
  const ctx = await setupTest({ isGatewayMetered: true });
  const taskID = await ctx.seed.meteredTask(3);

  const gateway = buildStubModelMeter();

  gateway.readSandbox
    .mockResolvedValueOnce(buildCountAnswer(0.5))
    .mockResolvedValueOnce(buildCountAnswer(0.5))
    .mockResolvedValueOnce(buildCountAnswer(0.75));

  const runner = await ctx.startRunner({ gateway });

  await ctx.runNextStep(runner);

  const [sandbox] = await ctx.sandboxes.list(taskID);
  const run = await readOpenRun(ctx.context.log.writer.db, taskID);

  invariant(run !== null && sandbox !== undefined, 'the step opened a task run in a sandbox');

  const reads = await ctx.readKinds('task.meter_read');
  const usage = await readRunUsage(ctx.context, run);
  const ledger = await readLedger(ctx.context.log.writer.db);

  expect(reads.map((read) => read.payload)).toStrictEqual([
    { taskRunID: run.runID, sandbox: sandbox.id, reason: 'run_start', countMicros: 500_000 },
    { taskRunID: run.runID, sandbox: sandbox.id, reason: 'step_end', countMicros: 750_000 },
  ]);

  expect(run.opened.meter).toBe('gateway');
  expect(usage.used.dollars).toBe(0.25);

  expect(ledger.filter((row) => row.counter === `task_run:${run.runID}`)).toStrictEqual([
    {
      counter: `task_run:${run.runID}`,
      unit: 'micros:USD',
      periodKind: 'none',
      periodStart: '',
      amount: 250_000,
    },
  ]);
});

test('it sets the limit of the sandbox at the start of a task run to its count plus the limit of the task run', async () => {
  const ctx = await setupTest({ isGatewayMetered: true });
  const taskID = await ctx.seed.meteredTask(3);

  const gateway = buildStubModelMeter();

  gateway.readSandbox.mockResolvedValueOnce(buildCountAnswer(0.5));

  const runner = await ctx.startRunner({ gateway });

  await ctx.runNextStep(runner);

  const [sandbox] = await ctx.sandboxes.list(taskID);

  invariant(sandbox !== undefined, 'the step woke a sandbox');

  expect(gateway.patchSandbox.mock.calls[0]).toStrictEqual([sandbox.id, { dollars: 3.5 }, 0]);
});

test('it runs no turn for a step whose read of the sandbox gets no answer, and starts it again after the delay', async () => {
  const ctx = await setupTest({ isGatewayMetered: true });

  await ctx.seed.meteredTask(3);

  const gateway = buildStubModelMeter();

  gateway.readSandbox.mockResolvedValueOnce({ kind: 'unreachable', reason: 'no answer' });

  const runner = await ctx.startRunner({ gateway });

  const stepping = ctx.runNextStep(runner);

  await waitForCondition(() => ctx.clock.delays.includes(5000));

  expect(ctx.guest.turns).toHaveLength(0);

  ctx.clock.advance(5000);

  await stepping;

  const errored = await ctx.readKinds('task.step_errored');
  const committed = await ctx.readKinds('task.step_committed');

  expect(errored).toStrictEqual([]);
  expect(committed).toStrictEqual([]);

  await ctx.runNextStep(runner);

  expect(ctx.guest.turns).toHaveLength(1);
});

test('it runs no turn for a step whose sandbox did not take its limit', async () => {
  const ctx = await setupTest({ isGatewayMetered: true });

  await ctx.seed.meteredTask(3);

  const gateway = buildStubModelMeter();

  gateway.patchSandbox.mockResolvedValue({ kind: 'unreachable', reason: 'no answer' });

  const runner = await ctx.startRunner({ gateway });

  const stepping = ctx.runNextStep(runner);

  await waitForCondition(() => ctx.clock.delays.includes(5000));

  ctx.clock.advance(5000);

  await stepping;

  const committed = await ctx.readKinds('task.step_committed');

  expect(ctx.guest.turns).toHaveLength(0);
  expect(committed).toStrictEqual([]);
});

test('it ends a step that its sandbox refused at its limit with the dollar limit of the task run', async () => {
  const ctx = await setupTest({ isGatewayMetered: true });
  const taskID = await ctx.seed.meteredTask(3);

  const gateway = buildStubModelMeter();

  gateway.readSandbox
    .mockResolvedValueOnce(buildCountAnswer(0))
    .mockResolvedValueOnce(buildCountAnswer(0))
    .mockResolvedValueOnce(
      buildCountAnswer(2.5, {
        counter: 'sandbox',
        route: 'router-b',
        provider: 'main',
        atMs: 9_000_000,
      }),
    );

  const runner = await ctx.startRunner({ gateway });

  await ctx.runNextStep(runner);

  const [ended] = await ctx.readKinds('task.run_ended');
  const [limit] = await ctx.readKinds('task.limit_reached');

  expect(ended?.payload).toMatchObject({ taskID, cause: 'limit', detail: { meter: 'dollars' } });
  expect(limit?.payload).toMatchObject({ taskID });
});

test('it ends at the dollar limit a step whose guest threw after its sandbox refused a request, with no step error', async () => {
  const ctx = await setupTest({ isGatewayMetered: true });
  const taskID = await ctx.seed.meteredTask(3);

  const gateway = buildStubModelMeter();

  gateway.readSandbox
    .mockResolvedValueOnce(buildCountAnswer(0))
    .mockResolvedValueOnce(buildCountAnswer(0))
    .mockResolvedValueOnce(
      buildCountAnswer(2.5, {
        counter: 'sandbox',
        route: 'router-b',
        provider: 'main',
        atMs: 9_000_000,
      }),
    );

  ctx.guest.addKindReplies('worker', { failure: 'the guest lost its model stream' });

  const runner = await ctx.startRunner({ gateway });

  await ctx.runNextStep(runner);

  const [ended] = await ctx.readKinds('task.run_ended');
  const errored = await ctx.readKinds('task.step_errored');

  expect(ended?.payload).toMatchObject({ taskID, cause: 'limit', detail: { meter: 'dollars' } });
  expect(errored).toStrictEqual([]);
});

test('it holds a step whose kept sandbox the gateway cannot register, and runs no turn and records no step error', async () => {
  const ctx = await setupTest({ isGatewayMetered: true });
  const taskID = await ctx.seed.meteredTask(3);
  const first = await ctx.startRunner({ gateway: buildStubModelMeter() });

  await ctx.runNextStep(first);
  await ctx.writeMessage(taskID, 'Only the morning tide, please.');

  const down = buildStubModelMeter();

  down.readSandbox.mockResolvedValueOnce({ kind: 'unreachable', reason: 'no answer' });

  const restarted = await ctx.startRunner({
    gateway: buildStubModelMeter(),
    sandboxes: withSandboxCounts(ctx.sandboxes, { gateway: down, log: () => {} }),
  });

  const stepping = ctx.runNextStep(restarted);

  await waitForCondition(() => ctx.clock.delays.includes(5000));

  const errored = await ctx.readKinds('task.step_errored');

  ctx.clock.advance(5000);

  await stepping;

  expect(errored).toStrictEqual([]);
  expect(ctx.guest.turns).toHaveLength(1);
});

test('it ends no step at the limit for a refusal that came before the step began', async () => {
  const ctx = await setupTest({ isGatewayMetered: true });

  await ctx.seed.meteredTask(3);

  const gateway = buildStubModelMeter();

  gateway.readSandbox
    .mockResolvedValueOnce(buildCountAnswer(0))
    .mockResolvedValueOnce(buildCountAnswer(0))
    .mockResolvedValueOnce(
      buildCountAnswer(0.1, {
        counter: 'sandbox',
        route: 'router-b',
        provider: 'main',
        atMs: 1000,
      }),
    );

  const runner = await ctx.startRunner({ gateway });

  await ctx.runNextStep(runner);

  const ended = await ctx.readKinds('task.run_ended');

  expect(ended).toStrictEqual([]);
});

test('it runs no turn for a task run whose count is at its limit, and ends it at the limit', async () => {
  const ctx = await setupTest({ isGatewayMetered: true });
  const taskID = await ctx.seed.meteredTask(1);

  const gateway = buildStubModelMeter();

  gateway.readSandbox
    .mockResolvedValueOnce(buildCountAnswer(0))
    .mockResolvedValueOnce(buildCountAnswer(0))
    .mockResolvedValueOnce(buildCountAnswer(0.5))
    .mockResolvedValueOnce(buildCountAnswer(1.5));

  const runner = await ctx.startRunner({ gateway });

  await ctx.runNextStep(runner);
  await ctx.writeMessage(taskID, 'Only the morning tide, please.');
  await ctx.runNextStep(runner);

  const [ended] = await ctx.readKinds('task.run_ended');

  expect(ctx.guest.turns).toHaveLength(1);
  expect(gateway.readSandbox.mock.calls).toHaveLength(5);
  expect(ended?.payload).toMatchObject({ cause: 'limit', used: { dollars: 1.5 } });
});

test('it holds the end of a task run, and keeps its sandbox, until the gateway answers its end read', async () => {
  const ctx = await setupTest({ isGatewayMetered: true });
  const taskID = await ctx.seed.meteredTask(3);

  const gateway = buildStubModelMeter();

  gateway.readSandbox
    .mockResolvedValueOnce(buildCountAnswer(0))
    .mockResolvedValueOnce(buildCountAnswer(0))
    .mockResolvedValueOnce(buildCountAnswer(0.5))
    .mockResolvedValue({ kind: 'unreachable', reason: 'no answer' });

  const runner = await ctx.startRunner({ gateway });

  await ctx.runNextStep(runner);

  const closing = writeTaskControl(ctx.context, { taskID, control: 'close' });

  await waitForCondition(() => ctx.events.includes('task.meter_read_failed'));

  const endedBefore = await ctx.readKinds('task.run_ended');
  const closedBefore = await ctx.readKinds('task.closed');
  const kept = await ctx.sandboxes.list(taskID);

  gateway.readSandbox.mockResolvedValue(buildCountAnswer(0.6));
  ctx.clock.advance(5000);

  await closing;

  await waitForCondition(async () => {
    const remaining = await ctx.sandboxes.list(taskID);

    return remaining.length === 0;
  });

  const reads = await ctx.readKinds('task.meter_read');
  const [ended] = await ctx.readKinds('task.run_ended');

  expect(endedBefore).toStrictEqual([]);
  expect(closedBefore).toStrictEqual([]);
  expect(kept).toHaveLength(1);

  expect(reads.map((read) => [read.payload['reason'], read.payload['countMicros']])).toStrictEqual([
    ['run_start', 0],
    ['step_end', 500_000],
    ['run_end', 600_000],
  ]);

  expect(ended?.payload).toMatchObject({ used: { dollars: 0.6 } });
});

test('it ends at its limit the task run of a step only once the gateway answers the end read', async () => {
  const ctx = await setupTest({ isGatewayMetered: true });
  const taskID = await ctx.seed.meteredTask(3);

  const gateway = buildStubModelMeter();

  gateway.readSandbox
    .mockResolvedValueOnce(buildCountAnswer(0))
    .mockResolvedValueOnce(buildCountAnswer(0))
    .mockResolvedValueOnce(
      buildCountAnswer(2.5, {
        counter: 'sandbox',
        route: 'router-b',
        provider: 'main',
        atMs: 9_000_000,
      }),
    )
    .mockResolvedValue({ kind: 'unreachable', reason: 'no answer' });

  const runner = await ctx.startRunner({ gateway });

  const stepping = ctx.runNextStep(runner);

  await waitForCondition(() => ctx.events.includes('task.meter_read_failed'));

  const endedBefore = await ctx.readKinds('task.run_ended');
  const committedBefore = await ctx.readKinds('task.step_committed');

  gateway.readSandbox.mockResolvedValue(buildCountAnswer(2.75));
  ctx.clock.advance(5000);

  await stepping;

  const reads = await ctx.readKinds('task.meter_read');
  const [ended] = await ctx.readKinds('task.run_ended');

  expect(endedBefore).toStrictEqual([]);
  expect(committedBefore).toStrictEqual([]);

  expect(reads.map((read) => read.payload['reason'])).toStrictEqual([
    'run_start',
    'step_end',
    'run_end',
  ]);

  expect(ended?.payload).toMatchObject({ taskID, cause: 'limit', used: { dollars: 2.75 } });
});

test('it serves a definition task that names a whole server the tools that server exposes after the run starts', async () => {
  const server = buildServerToolSource(['boxxy.item_get', 'boxxy.item_list']);

  const ctx = await setupTest({ sources: [server.source] });

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'chase-items',
    definitionHash: 'hash-1',
    version: { tools: ['boxxy.*'] },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-server');

  const gate = Promise.withResolvers<void>();

  ctx.guest.addReplies({ text: 'Done.', gate: () => gate.promise });

  const runner = await ctx.startRunner({ tools: ctx.endpoint });

  const stepping = ctx.runNextStep(runner);

  await waitForCondition(() => ctx.guest.received.length === 1);

  const [received] = ctx.guest.received;

  invariant(received);

  const before = await ctx.readToolNames(received);

  server.expose(['boxxy.item_get']);

  const after = await ctx.readToolNames(received);

  gate.resolve();

  await stepping;

  expect(before).toStrictEqual([]);
  expect(after).toStrictEqual(['boxxy.item_get']);
});

test('it serves a definition task that names one server tool only that tool', async () => {
  const server = buildServerToolSource(['boxxy.item_get', 'boxxy.item_list']);

  const ctx = await setupTest({ sources: [server.source] });

  server.expose(['boxxy.item_get', 'boxxy.item_list']);

  const taskID = await ctx.writeDefinitionTask({
    definitionID: 'chase-items',
    definitionHash: 'hash-1',
    version: { tools: ['boxxy.item_list'] },
  });

  await ctx.writeFire(taskID, 'hash-1', 'fire-one');

  const gate = Promise.withResolvers<void>();

  ctx.guest.addReplies({ text: 'Done.', gate: () => gate.promise });

  const runner = await ctx.startRunner({ tools: ctx.endpoint });

  const stepping = ctx.runNextStep(runner);

  await waitForCondition(() => ctx.guest.received.length === 1);

  const [received] = ctx.guest.received;

  invariant(received);

  const names = await ctx.readToolNames(received);

  gate.resolve();

  await stepping;

  expect(names).toStrictEqual(['boxxy.item_list']);
});

test('it runs a task step on a key that the credential store holds under a stored name', async () => {
  const ctx = await setupTest({ taskCredential: 'stored:work-key' });

  await ctx.credentials.store.writeStored('work-key', 'not-a-real-stored-key-1');

  const added: SecretSpec[] = [];

  const sandboxes = {
    ...ctx.sandboxes,
    addSecret: (secret: SecretSpec) => {
      added.push(secret);

      return ctx.sandboxes.addSecret(secret);
    },
  };

  const starter = await ctx.seed.conversationStep();

  await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner({ sandboxes });

  await ctx.runNextStep(runner);

  expect(added.map((secret) => [secret.value, secret.reference])).toStrictEqual([
    ['not-a-real-stored-key-1', 'stored:work-key'],
  ]);
});

test('it runs the next step of a task on a new imp that holds the replaced key, and removes the old imp', async () => {
  const ctx = await setupTest({ taskCredential: 'stored:work-key' });

  await ctx.credentials.store.writeStored('work-key', 'not-a-real-stored-key-1');

  const added: SecretSpec[] = [];

  const sandboxes = {
    ...ctx.sandboxes,
    addSecret: (secret: SecretSpec) => {
      added.push(secret);

      return ctx.sandboxes.addSecret(secret);
    },
  };

  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const runner = await ctx.startRunner({ sandboxes });

  await ctx.runNextStep(runner);

  const before = await ctx.sandboxes.list(taskID);

  await ctx.credentials.store.writeStored('work-key', 'not-a-real-stored-key-2');
  await ctx.writeMessage(taskID, 'Only the morning tide, please.');
  await ctx.runNextStep(runner);

  const after = await ctx.sandboxes.list(taskID);

  const secretNames = new Map(added.map((secret) => [secret.value, secret.name]));

  expect({
    before: before.map((sandbox) => sandbox.spec.grants[0]?.secret),
    after: after.map((sandbox) => sandbox.spec.grants[0]?.secret),
    turnSandboxes: [...new Set(ctx.guest.received.map((received) => received.sandboxID))],
  }).toStrictEqual({
    before: [secretNames.get('not-a-real-stored-key-1')],
    after: [secretNames.get('not-a-real-stored-key-2')],
    turnSandboxes: [...before, ...after].map((sandbox) => sandbox.id),
  });
});

test("it starts the next step of a task on the loop harness in a new sandbox once a step abandoned its guest's stop, while the old sandbox's removal still waits", async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at noon.') },
    { kind: 'answer', answer: buildMockLoopAnswer('The morning tide is at 06:10.') },
  ]);

  // every destroy waits on a removal that the test never ends
  const removal = Promise.withResolvers<void>();
  const destroys: string[] = [];

  const holdDestroy = (sandbox: Sandbox): Sandbox => ({
    ...sandbox,
    destroy: async () => {
      destroys.push(sandbox.id);

      await removal.promise;

      await sandbox.destroy();
    },
  });

  const sandboxes: SandboxAdapter = {
    ...ctx.sandboxes,
    create: async (spec) => {
      const created = await ctx.sandboxes.create(spec);

      return holdDestroy(created);
    },
    read: async (id) => {
      const read = await ctx.sandboxes.read(id);

      return read === null ? null : holdDestroy(read);
    },
    list: async (owner) => {
      const listed = await ctx.sandboxes.list(owner);

      return listed.map((sandbox) => holdDestroy(sandbox));
    },
  };

  // the first guest's stop never ends
  const startedIn: string[] = [];
  const stops = { count: 0 };

  const hangingStops = [
    () => {
      stops.count += 1;

      return new Promise<void>(() => {});
    },
  ];

  const startGuest: StartLoopGuest = async (sandbox) => {
    startedIn.push(sandbox.id);

    const guest = await scripted.startGuest();

    return { ...guest, stop: hangingStops.shift() ?? guest.stop };
  };

  const runner = await ctx.startRunner({
    sandboxes,
    loop: { startGuest, unansweredLimit: 3, expireAfterMs: 365 * 86_400_000 },
  });

  const abandoning = ctx.runNextStep(runner);

  await waitForCondition(() => stops.count === 1);

  ctx.clock.advance(5000);

  // past any bounded wait on the removal as well
  await waitForCondition(() => destroys.length === 1);

  ctx.clock.advance(5000);

  await abandoning;

  await ctx.writeMessage(taskID, 'Only the morning tide, please.');
  await ctx.runNextStep(runner);

  const [abandoned, next] = startedIn;

  expect({
    starts: startedIn.length,
    isNewSandbox: next !== abandoned,
    destroys,
  }).toStrictEqual({ starts: 2, isNewSandbox: true, destroys: startedIn.slice(0, 1) });
});

test('it retires the sandbox of a task on the loop harness on a forget, with no wait for its removal, and the next step starts its guest in a new sandbox', async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { persona: 'default', memory: 'read' },
  });

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at noon.') },
    { kind: 'answer', answer: buildMockLoopAnswer('The morning tide is at 06:10.') },
  ]);

  // every destroy waits on a removal that the test never ends
  const removal = Promise.withResolvers<void>();
  const destroys: string[] = [];

  const holdDestroy = (sandbox: Sandbox): Sandbox => ({
    ...sandbox,
    destroy: async () => {
      destroys.push(sandbox.id);

      await removal.promise;

      await sandbox.destroy();
    },
  });

  const sandboxes: SandboxAdapter = {
    ...ctx.sandboxes,
    create: async (spec) => {
      const created = await ctx.sandboxes.create(spec);

      return holdDestroy(created);
    },
    read: async (id) => {
      const read = await ctx.sandboxes.read(id);

      return read === null ? null : holdDestroy(read);
    },
    list: async (owner) => {
      const listed = await ctx.sandboxes.list(owner);

      return listed.map((sandbox) => holdDestroy(sandbox));
    },
  };

  const startedIn: string[] = [];

  const startGuest: StartLoopGuest = (sandbox) => {
    startedIn.push(sandbox.id);

    return scripted.startGuest();
  };

  const runner = await ctx.startRunner({
    sandboxes,
    loop: { startGuest, unansweredLimit: 3, expireAfterMs: 365 * 86_400_000 },
  });

  await ctx.runNextStep(runner);
  await runner.cleanupSessions({ itemID: 'item-bees' });
  await ctx.writeMessage(taskID, 'Only the morning tide, please.');
  await ctx.runNextStep(runner);

  const [forgotten, next] = startedIn;

  expect({
    starts: startedIn.length,
    isNewSandbox: next !== forgotten,
    destroys,
  }).toStrictEqual({ starts: 2, isNewSandbox: true, destroys: startedIn.slice(0, 1) });
});

test('it ends a task step on the loop harness held, with no further request in the sandbox of a guest whose stop it abandoned, and the next step sends that request from a new sandbox', async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  // the overflow asks for a compaction request after the turn's request, in the same step
  const scripted = buildScriptedLoopGuest([
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overflow', detail: 'the input passed the window' },
    },
    { kind: 'answer', answer: buildMockLoopAnswer('You asked for the high tides on Saturday.') },
    { kind: 'answer', answer: buildMockLoopAnswer('The high tides are at 06:10 and 18:40.') },
  ]);

  // every destroy waits on a removal that the test never ends
  const removal = Promise.withResolvers<void>();
  const destroys: string[] = [];

  const holdDestroy = (sandbox: Sandbox): Sandbox => ({
    ...sandbox,
    destroy: async () => {
      destroys.push(sandbox.id);

      await removal.promise;

      await sandbox.destroy();
    },
  });

  const sandboxes: SandboxAdapter = {
    ...ctx.sandboxes,
    create: async (spec) => {
      const created = await ctx.sandboxes.create(spec);

      return holdDestroy(created);
    },
    read: async (id) => {
      const read = await ctx.sandboxes.read(id);

      return read === null ? null : holdDestroy(read);
    },
    list: async (owner) => {
      const listed = await ctx.sandboxes.list(owner);

      return listed.map((sandbox) => holdDestroy(sandbox));
    },
  };

  // the first guest's stop never ends
  const startedIn: string[] = [];
  const stops = { count: 0 };

  const hangingStops = [
    () => {
      stops.count += 1;

      return new Promise<void>(() => {});
    },
  ];

  const startGuest: StartLoopGuest = async (sandbox) => {
    startedIn.push(sandbox.id);

    const guest = await scripted.startGuest();

    return { ...guest, stop: hangingStops.shift() ?? guest.stop };
  };

  const runner = await ctx.startRunner({
    sandboxes,
    loop: { startGuest, unansweredLimit: 3, expireAfterMs: 365 * 86_400_000 },
  });

  const abandoning = ctx.runNextStep(runner);

  await waitForCondition(() => stops.count === 1);

  ctx.clock.advance(5000);

  // past any bounded wait on the removal as well
  await waitForCondition(() => destroys.length === 1);

  ctx.clock.advance(5000);

  await abandoning;

  const startsInAbandoningStep = startedIn.length;

  await ctx.runNextStep(runner);

  const interrupted = await ctx.readKinds('task.step_interrupted');
  const summaries = await ctx.readKinds('model.session_summarized');

  const [abandoned, ...later] = startedIn;

  expect({
    startsInAbandoningStep,
    held: interrupted
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['isHeld'] ?? null),
    later: later.map((id) => id === abandoned),
    summaries: summaries.map((record) => record.payload['trigger']),
  }).toStrictEqual({
    startsInAbandoningStep: 1,
    held: [true],
    later: [false, false],
    summaries: ['overflow'],
  });
});

test('it fails a task on the loop harness at the third death of its guest, each a request with no answer', async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const scripted = buildScriptedLoopGuest([
    { kind: 'close' },
    { kind: 'close' },
    { kind: 'close' },
  ]);

  const runner = await ctx.startRunner({
    loop: {
      startGuest: scripted.startGuest,
      unansweredLimit: 3,
      expireAfterMs: 365 * 86_400_000,
    },
  });

  await ctx.runNextStepWithNoRetryDelay(runner);
  await ctx.runNextStepWithNoRetryDelay(runner);
  await ctx.runNextStepWithNoRetryDelay(runner);

  const progress = await readTestTaskProgress(ctx.context, taskID);
  const ends = await ctx.readKinds('model.request_ended');
  const errors = await ctx.readKinds('task.step_errored');

  expect({
    state: progress.state,
    ends: ends
      .filter((record) => record.thread === taskID)
      .map((record) => [record.payload['outcome'], record.payload['error']]),
    errors: errors
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['reason']),
  }).toStrictEqual({
    state: 'failed',
    ends: [
      ['failed', 'guest'],
      ['failed', 'guest'],
      ['failed', 'guest'],
    ],
    errors: ['guest', 'guest', 'guest'],
  });
});

test("it fails a task on the loop harness at once on a refused input, sends that input again to no guest, and keeps the model API's reason in the request's end only", async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const scripted = buildScriptedLoopGuest([
    {
      kind: 'answer',
      answer: {
        type: 'failed',
        error: 'invalid_request',
        detail: 'messages.0.content names a block type the model cannot read',
      },
    },
  ]);

  const runner = await ctx.startRunner({
    loop: {
      startGuest: scripted.startGuest,
      unansweredLimit: 3,
      expireAfterMs: 365 * 86_400_000,
    },
  });

  await ctx.runNextStepWithNoRetryDelay(runner);

  const progress = await readTestTaskProgress(ctx.context, taskID);
  const errors = await ctx.readKinds('task.step_errored');
  const ends = await ctx.readKinds('model.request_ended');

  const end = ends.find((record) => record.thread === taskID);
  const payloads = JSON.stringify([...errors, ...ends].map((record) => record.payload));
  const request = end === undefined ? null : modelRequestEndedCodec.decode(end.payload).request;

  expect({
    state: progress.state,
    requests: scripted.sent.filter((frame) => frame.type === 'request').length,
    errors: errors
      .filter((record) => record.thread === taskID)
      .map((record) => [record.payload['reason'], record.erasable]),
    endErasable: end?.erasable,
    isDetailInAPayload: payloads.includes('names a block type'),
  }).toStrictEqual({
    state: 'failed',
    requests: 1,
    errors: [
      [
        'invalid_request',
        {
          status: 'readable',
          fields: {
            message: `the loop step failed: invalid_request: the model API refused request ${request}`,
          },
        },
      ],
    ],
    endErasable: {
      status: 'readable',
      fields: { detail: 'messages.0.content names a block type the model cannot read' },
    },
    isDetailInAPayload: false,
  });
});

test("it keeps an interrupted task turn on the loop harness ready with the mark on its turn's record, and the next step sends a new request", async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at noon.'), when: 'on_abort' },
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at 12:40.') },
  ]);

  const runner = await ctx.startRunner({
    loop: {
      startGuest: scripted.startGuest,
      unansweredLimit: 3,
      expireAfterMs: 365 * 86_400_000,
    },
  });

  const cut = ctx.runNextStep(runner);

  await waitForCondition(() => scripted.sent.some((frame) => frame.type === 'request'));

  const control = await writeTaskControl(ctx.context, { taskID, control: 'interrupt' });

  await cut;

  const progress = await readTestTaskProgress(ctx.context, taskID);

  await ctx.runNextStep(runner);

  const turns = await ctx.readKinds('model.turn_ended');
  const ends = await ctx.readKinds('model.request_ended');

  expect({
    control,
    stateAfterCut: progress.state,
    turns: turns
      .filter((record) => record.thread === taskID)
      .map((record) => [record.payload['outcome'], record.payload['isInterrupted'] ?? null]),
    ends: ends
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['outcome']),
    requests: scripted.sent.filter((frame) => frame.type === 'request').length,
  }).toStrictEqual({
    control: {
      status: 'controlled',
      state: 'running',
      isPauseRequested: false,
      sequence: expect.any(Number),
    },
    stateAfterCut: 'ready',
    turns: [
      ['interrupted', true],
      ['finished', null],
    ],
    ends: ['aborted'],
    requests: 2,
  });
});

test("it stores nothing more of a task step on the loop harness once a forget finishes during its request, and the next step opens a new transcript with the forget's notice", async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at noon.'), when: 'on_release' },
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at 12:40.') },
  ]);

  const runner = await ctx.startRunner({
    loop: {
      startGuest: scripted.startGuest,
      unansweredLimit: 3,
      expireAfterMs: 365 * 86_400_000,
    },
  });

  const cut = ctx.runNextStep(runner);

  await waitForCondition(() => scripted.sent.some((frame) => frame.type === 'request'));

  await ctx.finishForget('record');

  scripted.releaseAnswer();

  await cut;

  const progress = await readTestTaskProgress(ctx.context, taskID);

  await ctx.runNextStep(runner);

  const interrupted = await ctx.readKinds('task.step_interrupted');
  const errors = await ctx.readKinds('task.step_errored');
  const openings = await ctx.readKinds('model.transcript_opened');
  const messages = await ctx.readKinds('model.message');
  const ends = await ctx.readKinds('model.request_ended');

  expect({
    stateAfterCut: progress.state,
    interrupted: interrupted
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['isHeld'] ?? null),
    errors: errors.filter((record) => record.thread === taskID),
    openings: openings
      .filter((record) => record.thread === taskID)
      .map((record) => [record.payload['reason'], record.erasable.status]),
    messages: messages
      .filter((record) => record.thread === taskID)
      .map((record) => record.erasable.status),
    ends: ends
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['outcome']),
  }).toStrictEqual({
    stateAfterCut: 'ready',
    interrupted: [true],
    errors: [],
    openings: [
      ['first', 'shredded'],
      ['forget', 'readable'],
    ],
    messages: ['readable'],
    ends: ['interrupted'],
  });
});

test("it holds the step of a loop task run that holds a report request when a forget finishes before the step's commit", async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at noon.') },
    { kind: 'answer', answer: buildMockLoopAnswer('The morning tide is at 06:10.') },
  ]);

  const runner = await ctx.startRunner({
    loop: {
      startGuest: scripted.startGuest,
      unansweredLimit: 3,
      expireAfterMs: 365 * 86_400_000,
    },
  });

  await ctx.runNextStep(runner);

  const [opened] = await ctx.readKinds('task.run_opened');

  invariant(opened);

  const runID = opened.payload['runID'];

  invariant(typeof runID === 'string', 'a task run opens with a run ID');

  await writeRecords(ctx.context.log, [
    {
      kind: 'task.run_report_requested',
      definitions: ctx.context.definitions(),
      thread: taskID,
      payload: { taskID, runID, stepKey: `${taskID}:2`, reportID: 'rep0000001' },
      erasable: { summary: 'Done.' },
    },
  ]);

  await ctx.writeMessage(taskID, 'Only the morning tide, please.');

  const forget = { isDone: false };

  setFaultPointHandler(async (id, context) => {
    if (id === 'step.commit.before' && context.id === taskID && !forget.isDone) {
      forget.isDone = true;

      await ctx.finishForget('record');
    }
  });

  onTestFinished(() => {
    setFaultPointHandler(null);
  });

  const committedBefore = await ctx.readKinds('task.step_committed');

  await ctx.runNextStep(runner);

  const committed = await ctx.readKinds('task.step_committed');
  const interrupted = await ctx.readKinds('task.step_interrupted');

  expect({
    commits: committed.length - committedBefore.length,
    interrupted: interrupted
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['isHeld'] ?? null),
  }).toStrictEqual({ commits: 0, interrupted: [true] });
});

test.each([
  { at: 'the plan before the step', counts: [0.5, 0.5, 3.6] },
  { at: 'the read at the step start', counts: [0.5, 0.5, 0.75, 3.6] },
])(
  'it runs a call with no stored intent once at the dollar limit at $at, so the round a loop task step left open gets its result before the pause, and sends no request',
  async (row) => {
    const ctx = await setupTest({ isGatewayMetered: true, taskHarness: 'loop' });
    const taskID = await ctx.seed.meteredTask(3);

    const gateway = buildStubModelMeter();

    for (const dollars of row.counts) {
      gateway.readSandbox.mockResolvedValueOnce(buildCountAnswer(dollars));
    }

    gateway.readSandbox.mockResolvedValue(buildCountAnswer(3.6));

    const answer = buildMockLoopAnswer('I will read the clock.');

    invariant(answer.type === 'answer');

    const scripted = buildScriptedLoopGuest([
      {
        kind: 'answer',
        answer: {
          ...answer,
          stop: 'calls',
          message: {
            ...answer.message,
            content: [{ type: 'call', id: 'call-1', name: 'time.now', input: {} }],
          },
        },
      },
    ]);

    const calls = { count: 0 };
    const stub = buildStubToolEndpoint();

    // the first call fails, and each later one stores its result's input as the tools module does
    const tools: typeof stub.endpoint = {
      startRun: async (run) => {
        const started = await stub.endpoint.startRun(run);

        return {
          ...started,
          runCall: async (_token, request, hooks) => {
            calls.count += 1;

            if (calls.count === 1) {
              throw new Error('the tool socket closed');
            }

            await withWriteTransaction(ctx.context.log.writer, (tx) =>
              hooks.writeBesideResult(tx, request.callKey, {
                sequence: 1,
                tool: request.tool,
                settled: {
                  outcome: 'result',
                  actionID: null,
                  sources: { message: 'owner_data' },
                  content: { message: 'It is noon.' },
                  reply: { kind: 'text', text: 'It is noon.', isError: false },
                },
              }),
            );

            return { content: [{ type: 'text', text: 'It is noon.' }] };
          },
        };
      },
    };

    const runner = await ctx.startRunner({
      tools,
      gateway,
      loop: {
        startGuest: scripted.startGuest,
        unansweredLimit: 3,
        expireAfterMs: 365 * 86_400_000,
      },
    });

    await ctx.runNextStepWithNoRetryDelay(runner);
    await ctx.runNextStepWithNoRetryDelay(runner);

    const paused = await ctx.readKinds('task.paused');
    const inputs = await ctx.readKinds('model.input_added');

    expect({
      calls: calls.count,
      requests: scripted.sent.filter((frame) => frame.type === 'request').length,
      paused: paused.map((record) => record.thread),
      toolInputs: inputs
        .filter((record) => record.thread === taskID && record.payload['source'] === 'tool')
        .map((record) => record.payload['callKey']),
    }).toStrictEqual({
      calls: 2,
      requests: 1,
      paused: [taskID],
      toolInputs: [expect.stringMatching(/^\d+:0$/u)],
    });
  },
);

test.each([
  { at: 'the plan before the step', counts: [0.5, 0.5, 3.6] },
  { at: 'the read at the step start', counts: [0.5, 0.5, 0.75, 3.6] },
])(
  'it settles a call with a stored intent at the dollar limit at $at and never runs it again, so the round a loop task step left open gets its result before the pause, and sends no request',
  async (row) => {
    const ctx = await setupTest({ isGatewayMetered: true, taskHarness: 'loop' });
    const taskID = await ctx.seed.meteredTask(3);

    const gateway = buildStubModelMeter();

    for (const dollars of row.counts) {
      gateway.readSandbox.mockResolvedValueOnce(buildCountAnswer(dollars));
    }

    gateway.readSandbox.mockResolvedValue(buildCountAnswer(3.6));

    const answer = buildMockLoopAnswer('I will read the clock.');

    invariant(answer.type === 'answer');

    const scripted = buildScriptedLoopGuest([
      {
        kind: 'answer',
        answer: {
          ...answer,
          stop: 'calls',
          message: {
            ...answer.message,
            content: [{ type: 'call', id: 'call-1', name: 'time.now', input: {} }],
          },
        },
      },
    ]);

    const counts = { calls: 0, settles: 0 };
    const stub = buildStubToolEndpoint();

    // the call stores its intent, as the tools module does, then fails before its result; the
    // settle stores the result's input
    const tools: typeof stub.endpoint = {
      startRun: async (run) => {
        const started = await stub.endpoint.startRun(run);

        return {
          ...started,
          runCall: async (_token, request) => {
            counts.calls += 1;

            await writeRecords(ctx.context.log, [
              {
                kind: toolCalledCodec.kind,
                definitions: { snapshotHash: 'sha256:test' },
                thread: taskID,
                payload: toolCalledCodec.encode({
                  callID: crypto.randomUUID(),
                  runID: run.runID,
                  toolUseID: 'call-1',
                  tool: 'time.now',
                  callKey: request.callKey,
                }),
                erasable: { input: {} },
              },
            ]);

            throw new Error('the tool socket closed');
          },
          settleCall: async (_token, called, hooks) => {
            counts.settles += 1;

            const callKey = toolCalledCodec.decode(called.payload).callKey;

            invariant(callKey !== undefined, 'the stored intent holds its call key');

            await withWriteTransaction(ctx.context.log.writer, (tx) =>
              hooks.writeBesideResult(tx, callKey, {
                sequence: 1,
                tool: toolCalledCodec.decode(called.payload).tool,
                settled: {
                  outcome: 'result',
                  actionID: null,
                  sources: { message: 'owner_data' },
                  content: { message: 'It is noon.' },
                  reply: { kind: 'text', text: 'It is noon.', isError: false },
                },
              }),
            );
          },
        };
      },
    };

    const runner = await ctx.startRunner({
      tools,
      gateway,
      loop: {
        startGuest: scripted.startGuest,
        unansweredLimit: 3,
        expireAfterMs: 365 * 86_400_000,
      },
    });

    await ctx.runNextStepWithNoRetryDelay(runner);
    await ctx.runNextStepWithNoRetryDelay(runner);

    const paused = await ctx.readKinds('task.paused');
    const inputs = await ctx.readKinds('model.input_added');

    expect({
      ...counts,
      requests: scripted.sent.filter((frame) => frame.type === 'request').length,
      paused: paused.map((record) => record.thread),
      toolInputs: inputs
        .filter((record) => record.thread === taskID && record.payload['source'] === 'tool')
        .map((record) => record.payload['callKey']),
    }).toStrictEqual({
      calls: 1,
      settles: 1,
      requests: 1,
      paused: [taskID],
      toolInputs: [expect.stringMatching(/^\d+:0$/u)],
    });
  },
);

test('it meters the compaction of a task step on the loop harness once, beside each request of its turn', async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });

  await ctx.seed.meteredTask(3);

  const scripted = buildScriptedLoopGuest([
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'overflow', detail: 'the input passed the window' },
    },
    { kind: 'answer', answer: buildMockLoopAnswer('You asked for the high tides on Saturday.') },
    { kind: 'answer', answer: buildMockLoopAnswer('The high tides are at 06:10 and 18:40.') },
  ]);

  const runner = await ctx.startRunner({
    loop: {
      startGuest: scripted.startGuest,
      unansweredLimit: 3,
      expireAfterMs: 365 * 86_400_000,
    },
  });

  await ctx.runNextStep(runner);

  const messages = await ctx.readKinds('model.message');
  const ended = await ctx.readKinds('model.request_ended');
  const summaries = await ctx.readKinds('model.session_summarized');
  const reads = await ctx.readKinds('task.meter_read');

  // the prices of the router-b profile: $3 per million input tokens and $15 per million output
  const pricedMicros = [
    ...messages.map((record) => modelMessageCodec.decode(record.payload).usage),
    ...ended.map((record) => modelRequestEndedCodec.decode(record.payload).usage),
  ]
    .flatMap((usage) => (usage === undefined ? [] : [usage]))
    .map((usage) => usage.uncachedInputTokens * 3 + usage.outputTokens * 15)
    .reduce((total, micros) => total + micros, 0);

  expect({
    summaries: summaries.map((record) => record.payload['trigger']),
    stepEnd: reads.find((read) => read.payload['reason'] === 'step_end')?.payload['countMicros'],
  }).toStrictEqual({ summaries: ['overflow'], stepEnd: Math.ceil(pricedMicros) });
});

test('it settles the round that a task step on the loop harness left open in place of the report shortcut, and sends no request in that step', async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const answer = buildMockLoopAnswer('I will read the clock.');

  invariant(answer.type === 'answer');

  const scripted = buildScriptedLoopGuest([
    {
      kind: 'answer',
      answer: {
        ...answer,
        stop: 'calls',
        message: {
          ...answer.message,
          content: [{ type: 'call', id: 'call-1', name: 'time.now', input: {} }],
        },
      },
    },
  ]);

  const calls = { count: 0 };
  const stub = buildStubToolEndpoint();

  // the first call fails, and each later one stores its result's input as the tools module does
  const tools: typeof stub.endpoint = {
    startRun: async (run) => {
      const started = await stub.endpoint.startRun(run);

      return {
        ...started,
        runCall: async (_token, request, hooks) => {
          calls.count += 1;

          if (calls.count === 1) {
            throw new Error('the tool socket closed');
          }

          await withWriteTransaction(ctx.context.log.writer, (tx) =>
            hooks.writeBesideResult(tx, request.callKey, {
              sequence: 1,
              tool: request.tool,
              settled: {
                outcome: 'result',
                actionID: null,
                sources: { message: 'owner_data' },
                content: { message: 'It is noon.' },
                reply: { kind: 'text', text: 'It is noon.', isError: false },
              },
            }),
          );

          return { content: [{ type: 'text', text: 'It is noon.' }] };
        },
      };
    },
  };

  const runner = await ctx.startRunner({
    tools,
    loop: {
      startGuest: scripted.startGuest,
      unansweredLimit: 3,
      expireAfterMs: 365 * 86_400_000,
    },
  });

  await ctx.runNextStepWithNoRetryDelay(runner);

  const [opened] = await ctx.readKinds('task.run_opened');

  invariant(opened);

  const runID = opened.payload['runID'];

  invariant(typeof runID === 'string', 'a task run opens with a run ID');

  await writeRecords(ctx.context.log, [
    {
      kind: 'task.run_report_requested',
      definitions: ctx.context.definitions(),
      thread: taskID,
      payload: { taskID, runID, stepKey: `${taskID}:2`, reportID: 'rep0000001' },
      erasable: { summary: 'Done.' },
    },
  ]);

  const callsBefore = calls.count;
  const requestsBefore = scripted.sent.filter((frame) => frame.type === 'request').length;

  const commitsBefore = await ctx.readKinds('task.step_committed');

  await ctx.runNextStepWithNoRetryDelay(runner);

  const commits = await ctx.readKinds('task.step_committed');
  const inputs = await ctx.readKinds('model.input_added');

  expect({
    calls: calls.count - callsBefore,
    requests: scripted.sent.filter((frame) => frame.type === 'request').length - requestsBefore,
    commits: commits
      .filter((record) => record.thread === taskID)
      .slice(commitsBefore.filter((record) => record.thread === taskID).length)
      .map((record) => record.payload['nextState']),
    toolInputs: inputs
      .filter((record) => record.thread === taskID && record.payload['source'] === 'tool')
      .map((record) => record.payload['callKey']),
  }).toStrictEqual({
    calls: 1,
    requests: 0,
    commits: ['ready'],
    toolInputs: [expect.stringMatching(/^\d+:0$/u)],
  });
});

test('it stores no failure of a task step on the loop harness that fails after a forget finished during it', async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const scripted = buildScriptedLoopGuest([
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'invalid_request', detail: 'the tide table is too long' },
    },
  ]);

  const startGuest: StartLoopGuest = async () => {
    await ctx.finishForget('record');

    return scripted.startGuest();
  };

  const runner = await ctx.startRunner({
    loop: {
      startGuest,
      unansweredLimit: 3,
      expireAfterMs: 365 * 86_400_000,
    },
  });

  await ctx.runNextStepWithNoRetryDelay(runner);

  const progress = await readTestTaskProgress(ctx.context, taskID);
  const errors = await ctx.readKinds('task.step_errored');
  const interrupted = await ctx.readKinds('task.step_interrupted');

  expect({
    state: progress.state,
    errors: errors.filter((record) => record.thread === taskID),
    interrupted: interrupted
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['isHeld'] ?? null),
  }).toStrictEqual({ state: 'ready', errors: [], interrupted: [true] });
});

test('it ends a task step on the loop harness held when the key of the opening it wrote is removed with no finished forget', async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at noon.'), when: 'on_release' },
  ]);

  const runner = await ctx.startRunner({
    loop: {
      startGuest: scripted.startGuest,
      unansweredLimit: 3,
      expireAfterMs: 365 * 86_400_000,
    },
  });

  const cut = ctx.runNextStep(runner);

  await waitForCondition(() => scripted.sent.some((frame) => frame.type === 'request'));

  const openings = await ctx.readKinds('model.transcript_opened');

  const opening = openings.find((record) => record.thread === taskID);

  invariant(opening !== undefined, 'the step opened a transcript');

  await removeTestRecordKey(ctx.context.log, opening.sequence);

  scripted.releaseAnswer();

  await cut;

  const messages = await ctx.readKinds('model.message');
  const interrupted = await ctx.readKinds('task.step_interrupted');

  expect({
    messages: messages.filter((record) => record.thread === taskID),
    interrupted: interrupted
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['isHeld'] ?? null),
  }).toStrictEqual({ messages: [], interrupted: [true] });
});

test('it keeps a task on the loop harness ready after 3 steps that forgets cut, and the fourth step ends its turn', async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at noon.') },
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at noon.') },
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at noon.') },
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at 12:40.') },
  ]);

  const starts = { count: 0 };

  const startGuest: StartLoopGuest = async () => {
    starts.count += 1;

    if (starts.count <= 3) {
      await ctx.finishForget('record');
    }

    return scripted.startGuest();
  };

  const runner = await ctx.startRunner({
    loop: {
      startGuest,
      unansweredLimit: 3,
      expireAfterMs: 365 * 86_400_000,
    },
  });

  await ctx.runNextStepWithNoRetryDelay(runner);
  await ctx.runNextStepWithNoRetryDelay(runner);
  await ctx.runNextStepWithNoRetryDelay(runner);

  const progress = await readTestTaskProgress(ctx.context, taskID);

  await ctx.runNextStepWithNoRetryDelay(runner);

  const turns = await ctx.readKinds('model.turn_ended');

  expect({
    stateAfterCuts: progress.state,
    turns: turns
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['outcome']),
  }).toStrictEqual({ stateAfterCuts: 'ready', turns: ['finished'] });
});

test('it runs a task step on the loop harness to its end when an expiry finishes during it', async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at noon.') },
  ]);

  const startGuest: StartLoopGuest = async () => {
    await ctx.finishForget('expiry');

    return scripted.startGuest();
  };

  const runner = await ctx.startRunner({
    loop: {
      startGuest,
      unansweredLimit: 3,
      expireAfterMs: 365 * 86_400_000,
    },
  });

  await ctx.runNextStep(runner);

  const turns = await ctx.readKinds('model.turn_ended');
  const interrupted = await ctx.readKinds('task.step_interrupted');

  expect({
    turns: turns
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['outcome']),
    interrupted: interrupted.filter((record) => record.thread === taskID),
  }).toStrictEqual({ turns: ['finished'], interrupted: [] });
});

test('it stores no step error of a task step on the loop harness when a forget finishes after the step stored its failed request and before its step error', async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const scripted = buildScriptedLoopGuest([
    {
      kind: 'answer',
      answer: { type: 'failed', error: 'invalid_request', detail: 'the tide table is too long' },
    },
  ]);

  const runner = await ctx.startRunner({
    loop: {
      startGuest: scripted.startGuest,
      unansweredLimit: 3,
      expireAfterMs: 365 * 86_400_000,
    },
  });

  setFaultPointHandler(async (id) => {
    if (id === 'loop.step.threw') {
      await ctx.finishForget('record');
    }
  });

  onTestFinished(() => {
    setFaultPointHandler(null);
  });

  await ctx.runNextStepWithNoRetryDelay(runner);

  const progress = await readTestTaskProgress(ctx.context, taskID);
  const errors = await ctx.readKinds('task.step_errored');
  const ends = await ctx.readKinds('model.request_ended');
  const interrupted = await ctx.readKinds('task.step_interrupted');

  expect({
    state: progress.state,
    errors: errors.filter((record) => record.thread === taskID),
    ends: ends
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['error']),
    interrupted: interrupted
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['isHeld'] ?? null),
  }).toStrictEqual({ state: 'ready', errors: [], ends: ['invalid_request'], interrupted: [true] });
});

test('it commits nothing of a task step on the loop harness when a forget finishes just before its commit', async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at noon.') },
  ]);

  const runner = await ctx.startRunner({
    loop: {
      startGuest: scripted.startGuest,
      unansweredLimit: 3,
      expireAfterMs: 365 * 86_400_000,
    },
  });

  const committedBefore = await ctx.readKinds('task.step_committed');

  setFaultPointHandler(async (id, fault) => {
    if (id === 'step.commit.before' && fault.id === taskID) {
      await ctx.finishForget('record');
    }
  });

  onTestFinished(() => {
    setFaultPointHandler(null);
  });

  await ctx.runNextStep(runner);

  const committed = await ctx.readKinds('task.step_committed');
  const interrupted = await ctx.readKinds('task.step_interrupted');

  expect({
    committed: committed.length - committedBefore.length,
    interrupted: interrupted
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['isHeld'] ?? null),
  }).toStrictEqual({ committed: 0, interrupted: [true] });
});

test('it ends a task step on the loop harness held, with no step error, when a session cleanup cuts its request', async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { persona: 'default', memory: 'read' },
  });

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at noon.'), when: 'on_abort' },
  ]);

  const runner = await ctx.startRunner({
    loop: {
      startGuest: scripted.startGuest,
      unansweredLimit: 3,
      expireAfterMs: 365 * 86_400_000,
    },
  });

  const cut = ctx.runNextStep(runner);

  await waitForCondition(() => scripted.sent.some((frame) => frame.type === 'request'));

  const cleaned = await Promise.allSettled([runner.cleanupSessions({ itemID: 'item-bees' })]);

  await cut;

  const errors = await ctx.readKinds('task.step_errored');
  const interrupted = await ctx.readKinds('task.step_interrupted');

  expect({
    cleaned: cleaned.map((outcome) => outcome.status),
    errors: errors.filter((record) => record.thread === taskID),
    interrupted: interrupted
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['isHeld'] ?? null),
  }).toStrictEqual({ cleaned: ['fulfilled'], errors: [], interrupted: [true] });
});

test('it commits nothing of a task step on the loop harness when the key of the opening it read is removed after its last record and before it reads the thread again', async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at noon.') },
  ]);

  const runner = await ctx.startRunner({
    loop: {
      startGuest: scripted.startGuest,
      unansweredLimit: 3,
      expireAfterMs: 365 * 86_400_000,
    },
  });

  const committedBefore = await ctx.readKinds('task.step_committed');

  setFaultPointHandler(async (id, fault) => {
    if (id !== 'loop.round.settled' || fault.id !== taskID) {
      return;
    }

    const openings = await ctx.readKinds('model.transcript_opened');

    const opening = openings.find((record) => record.thread === taskID);

    invariant(opening !== undefined, 'the step opened a transcript');

    await removeTestRecordKey(ctx.context.log, opening.sequence);
  });

  onTestFinished(() => {
    setFaultPointHandler(null);
  });

  await ctx.runNextStep(runner);

  const committed = await ctx.readKinds('task.step_committed');
  const interrupted = await ctx.readKinds('task.step_interrupted');

  expect({
    committed: committed.length - committedBefore.length,
    interrupted: interrupted
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['isHeld'] ?? null),
  }).toStrictEqual({ committed: 0, interrupted: [true] });
});

test('it sends no request from a task step on the loop harness that read its transcript before a failed finish removed the keys, and the next step opens a new transcript', async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at noon.') },
    { kind: 'answer', answer: buildMockLoopAnswer('Sunday is at 12:40.') },
  ]);

  const runner = await ctx.startRunner({
    loop: {
      startGuest: scripted.startGuest,
      unansweredLimit: 3,
      expireAfterMs: 365 * 86_400_000,
    },
  });

  await ctx.runNextStep(runner);
  await ctx.writeMessage(taskID, 'Check Sunday too.');

  const finishes: string[] = [];

  setFaultPointHandler(async (id, fault) => {
    if (id === 'loop.request.before' && fault.id === taskID && finishes.length === 0) {
      const settled = await ctx.failForgetFinish();

      finishes.push(settled);
    }
  });

  onTestFinished(() => {
    setFaultPointHandler(null);
  });

  await ctx.runNextStep(runner);

  const requestsAfterCut = scripted.sent.filter((frame) => frame.type === 'request').length;

  const startedAfterCut = await ctx.readKinds('model.request_started');

  await ctx.runNextStep(runner);

  const interrupted = await ctx.readKinds('task.step_interrupted');
  const openings = await ctx.readKinds('model.transcript_opened');
  const turns = await ctx.readKinds('model.turn_ended');

  expect({
    finishes,
    requestsAfterCut,
    startedAfterCut: startedAfterCut.filter((record) => record.thread === taskID).length,
    interrupted: interrupted
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['isHeld'] ?? null),
    openings: openings
      .filter((record) => record.thread === taskID)
      .map((record) => [record.payload['reason'], record.erasable.status]),
    turns: turns
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['outcome']),
  }).toStrictEqual({
    finishes: ['rejected'],
    requestsAfterCut: 1,
    startedAfterCut: 1,
    interrupted: [true],
    openings: [
      ['first', 'shredded'],
      ['forget', 'readable'],
    ],
    turns: ['finished', 'finished'],
  });
});

test("it holds a started task's first step on the loop harness when a forget finishes between its opening and its first input, and the next step opens a transcript and ends the turn", async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { persona: 'default', memory: 'read' },
  });

  const memory = buildStubMemory({ pinned: [], pinnedUse: { items: 0, tokens: 0, budget: 2000 } });
  const reads = { count: 0 };

  // the opening reads memory before it is written, and the first input reads it again after
  memory.readTurnMemory.mockImplementation(async () => {
    reads.count += 1;

    if (reads.count === 2) {
      await ctx.finishForget('record');
    }

    return { kind: 'none' };
  });

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at noon.') },
  ]);

  const runner = await ctx.startRunner({
    memory: () => memory,
    loop: {
      startGuest: scripted.startGuest,
      unansweredLimit: 3,
      expireAfterMs: 365 * 86_400_000,
    },
  });

  await ctx.runNextStep(runner);

  const inputsAfterCut = await ctx.readKinds('model.input_added');

  await ctx.runNextStep(runner);

  const interrupted = await ctx.readKinds('task.step_interrupted');
  const openings = await ctx.readKinds('model.transcript_opened');
  const turns = await ctx.readKinds('model.turn_ended');

  expect({
    inputsAfterCut: inputsAfterCut.filter((record) => record.thread === taskID).length,
    interrupted: interrupted
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['isHeld'] ?? null),
    openings: openings
      .filter((record) => record.thread === taskID)
      .map((record) => [record.payload['reason'], record.erasable.status]),
    requests: scripted.sent.filter((frame) => frame.type === 'request').length,
    turns: turns
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['outcome']),
  }).toStrictEqual({
    inputsAfterCut: 0,
    interrupted: [true],
    openings: [
      ['first', 'shredded'],
      ['forget', 'readable'],
    ],
    requests: 1,
    turns: ['finished'],
  });
});

test('it removes the sandbox of a task step on the loop harness whose guest never stops, and the next step starts its guest in a new one', async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at noon.') },
    { kind: 'answer', answer: buildMockLoopAnswer('Low tide is at six.') },
  ]);

  const stops = { count: 0 };
  const guestSandboxes: string[] = [];

  const startGuest: StartLoopGuest = async (sandbox) => {
    guestSandboxes.push(sandbox.id);

    const guest = await scripted.startGuest();

    return {
      ...guest,
      stop: () => {
        stops.count += 1;

        return stops.count === 1 ? new Promise<void>(() => {}) : guest.stop();
      },
    };
  };

  const runner = await ctx.startRunner({
    loop: { startGuest, unansweredLimit: 3, expireAfterMs: 365 * 86_400_000 },
  });

  const stepping = ctx.runNextStep(runner);

  await waitForCondition(() => stops.count > 0 && ctx.clock.delays.includes(5000));

  ctx.clock.advance(5000);

  await stepping;

  const removed = await ctx.sandboxes.list(taskID);

  await ctx.writeMessage(taskID, 'And the low tide?');
  await ctx.runNextStep(runner);

  const [first, second] = guestSandboxes;

  expect({
    removed: removed.map((sandbox) => sandbox.id),
    isNewSandbox: first !== undefined && second !== undefined && first !== second,
  }).toStrictEqual({ removed: [], isNewSandbox: true });
});

test('it stores the answer of a task step on the loop harness whose guest never stops once one wait for the stop passes', async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
  });

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at noon.') },
  ]);

  const stops = { count: 0 };

  const startGuest: StartLoopGuest = async () => {
    const guest = await scripted.startGuest();

    return {
      ...guest,
      stop: () => {
        stops.count += 1;

        return new Promise<void>(() => {});
      },
    };
  };

  const runner = await ctx.startRunner({
    loop: {
      startGuest,
      unansweredLimit: 3,
      expireAfterMs: 365 * 86_400_000,
    },
  });

  const stepping = ctx.runNextStep(runner);

  await waitForCondition(() => stops.count > 0 && ctx.clock.delays.includes(5000));

  ctx.clock.advance(5000);

  await stepping;

  const messages = await ctx.readKinds('model.message');
  const turns = await ctx.readKinds('model.turn_ended');

  expect({
    stops: stops.count,
    messages: messages.filter((record) => record.thread === taskID).length,
    turns: turns
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['outcome']),
  }).toStrictEqual({ stops: 1, messages: 1, turns: ['finished'] });
});

test('it leaves the session guard after one wait for the stop when a session cleanup cuts a task step on the loop harness whose guest never stops, and a later cleanup runs', async () => {
  const ctx = await setupTest({ taskHarness: 'loop' });
  const starter = await ctx.seed.conversationStep();

  const taskID = await ctx.seed.task({
    starter: starter.claim,
    name: 'Tide tables',
    brief: 'Find the high tides for Saturday.',
    options: { persona: 'default', memory: 'read' },
  });

  const scripted = buildScriptedLoopGuest([
    { kind: 'answer', answer: buildMockLoopAnswer('High tide is at noon.'), when: 'on_abort' },
  ]);

  const stops = { count: 0 };

  const startGuest: StartLoopGuest = async () => {
    const guest = await scripted.startGuest();

    return {
      ...guest,
      stop: () => {
        stops.count += 1;

        return new Promise<void>(() => {});
      },
    };
  };

  const runner = await ctx.startRunner({
    loop: {
      startGuest,
      unansweredLimit: 3,
      expireAfterMs: 365 * 86_400_000,
    },
  });

  const cut = ctx.runNextStep(runner);

  await waitForCondition(() => scripted.sent.some((frame) => frame.type === 'request'));

  const cleaning = Promise.allSettled([runner.cleanupSessions({ itemID: 'item-bees' })]);

  await waitForCondition(() => stops.count > 0 && ctx.clock.delays.includes(5000));

  ctx.clock.advance(5000);

  await cut;

  const cleaned = await cleaning;
  const later = await Promise.allSettled([runner.cleanupSessions({ itemID: 'item-kale' })]);
  const errors = await ctx.readKinds('task.step_errored');
  const interrupted = await ctx.readKinds('task.step_interrupted');

  expect({
    stops: stops.count,
    cleaned: cleaned.map((outcome) => outcome.status),
    later: later.map((outcome) => outcome.status),
    errors: errors.filter((record) => record.thread === taskID),
    interrupted: interrupted
      .filter((record) => record.thread === taskID)
      .map((record) => record.payload['isHeld'] ?? null),
  }).toStrictEqual({
    stops: 1,
    cleaned: ['fulfilled'],
    later: ['fulfilled'],
    errors: [],
    interrupted: [true],
  });
});

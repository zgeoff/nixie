import { expect, mock, onTestFinished, test } from 'bun:test';
import {
  buildMockPageReply,
  buildStubSandboxAdapter,
  makeStubFetcher,
} from '@heynixie/connectors/test-utils';
import {
  buildWebFetchTool,
  makeFetchBackoff,
  readLinkTarget,
  startFetchSandbox,
} from '@heynixie/connectors/web';
import type { FileCredentialRef, StoredCredentialRef } from '@heynixie/credentials';
import { buildMockCredentialRef, createTestCredentials } from '@heynixie/credentials/test-utils';
import type { RecordInput } from '@heynixie/log/records';
import { withWriteTransaction } from '@heynixie/log/records';
import { modelSessionSummarizedCodec, resolveRoleProfile } from '@heynixie/models';
import { buildMockModelsConfig, buildStubModelMeter } from '@heynixie/models/test-utils';
import { buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { inboxKinds, waitNoticeCodec, writeInboxRecords } from '@heynixie/tasks/inbox';
import {
  claimTask,
  createConversationTask,
  createSystemTask,
  writeConversationRetryInTransaction,
} from '@heynixie/tasks/task';
import { readTestTaskProgress, writeTestTaskMessage } from '@heynixie/tasks/test-utils';
import { waitForCondition } from '@heynixie/testing';
import type { InboxMessage } from '@heynixie/wire/guest';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { renderSpendWaitNotice } from '../inbox/render-spend-wait-notice';
import { buildSeeder } from '../test-utils/build-seeder';
import { buildStubLiveTurnScript } from '../test-utils/build-stub-live-turn-script';
import { buildStubSessionScript } from '../test-utils/build-stub-session-script';
import { buildStubToolEndpoint } from '../test-utils/build-stub-tool-endpoint';
import { buildStubTurnScript } from '../test-utils/build-stub-turn-script';
import { readRecordsByKind } from '../test-utils/read-records-by-kind';
import { runNextStep } from '../test-utils/run-next-step';
import { startTestTasks } from '../test-utils/start-test-tasks';
import { takeGuestMessages } from '../test-utils/take-guest-messages';
import type { ConversationMemory, SessionIndex } from '../types';
import type { ConversationRunnerOptions } from './start-conversation-runner';
import { startConversationRunner } from './start-conversation-runner';

interface RunnerConfig {
  readonly models: ReturnType<typeof buildMockModelsConfig>;
  readonly credential: FileCredentialRef | StoredCredentialRef | null;
  readonly toolNames: readonly string[];
  readonly memory?: Pick<ConversationRunnerOptions, 'readTurnNote' | 'loadOrPinSkillCatalog'>;

  readonly index?: SessionIndex;
  readonly image?: string;
  readonly log?: ConversationRunnerOptions['log'];
  readonly clearFetchPauses?: ConversationRunnerOptions['clearFetchPauses'];

  readonly getDefinitions?: ConversationRunnerOptions['getDefinitions'];
  readonly messaging?: ConversationRunnerOptions['messaging'];
  readonly imageBudget?: ConversationRunnerOptions['imageBudget'];
  readonly gateway?: ConversationRunnerOptions['gateway'];
  readonly ownerName?: string;
}

type Runner = Awaited<ReturnType<typeof startConversationRunner>>;

async function setupTest() {
  const tasks = await startTestTasks();

  // the spend module adds the wait notice in a running nixie, and sessions depends on no feature
  inboxKinds.set([
    {
      kind: waitNoticeCodec.kind,
      wakes: () => false,
      render: (record, context) => renderSpendWaitNotice(record, context.at),
    },
  ]);

  onTestFinished(() => {
    inboxKinds.set([]);
  });

  const testDefinitions = {
    persona: 'You are nixie.',
    prompts: {},
    personaHash: 'sha256:persona-test',
    policyHash: 'sha256:policy-test',
  };

  const sandboxes = buildStubSandboxes();

  const credentials = await createTestCredentials({
    model_credentials: { anthropic: 'not-a-real-key', other: 'another-not-real-key' },
  });

  const tools = buildStubToolEndpoint();

  const readTurnMemory = mock<ConversationMemory['readTurnMemory']>(() =>
    Promise.resolve({ kind: 'none' }),
  );

  const writeMessage = (text: string) =>
    writeInboxRecords(tasks.context, [
      {
        kind: 'owner_message',
        definitions: { snapshotHash: 'sha256:test' },
        thread: 'conversation',
        erasable: { text },
      },
    ]);

  return {
    ...tasks,
    seed: buildSeeder(tasks),
    credentials,
    sandboxes,
    readTurnMemory,
    runs: tools.runs,
    steps: tools.steps,
    startRunner: (config: RunnerConfig) =>
      startConversationRunner({
        context: tasks.context,
        profile: {
          profile: resolveRoleProfile(config.models, 'conversation'),
          credential: config.credential,
        },
        store: credentials.store,
        sandboxes: sandboxes.adapter,
        tools: tools.endpoint,
        toolNames: config.toolNames,
        image: config.image ?? 'conversation',
        limits: { vcpus: 1, memoryMiB: 1024, diskMiB: 2048 },
        command: { argv: ['bun', '/opt/nixie/conversation/src/main.ts'], env: {} },
        getDefinitions: config.getDefinitions ?? (() => testDefinitions),
        ...config.memory,
        memory: () => ({
          readPinnedCore: () => Promise.resolve([]),
          readPinnedCoreUse: () => Promise.resolve({ items: 0, tokens: 0, budget: 2000 }),
          readIndex: () =>
            Promise.resolve(config.index ?? { text: '', items: 0, tokens: 0, budget: 0 }),
          readTurnMemory,
          readShortIDs: () => Promise.resolve(new Map()),
        }),
        clearFetchPauses: config.clearFetchPauses ?? (() => {}),
        log: config.log ?? (() => {}),
        messaging: config.messaging ?? {
          directory: [],
          unlisted: [],
          hopLimit: 20,
          ownerName: 'the owner',
          agentName: null,
        },
        memorySettings: { ownerName: config.ownerName ?? 'the owner' },
        ...(config.imageBudget === undefined ? {} : { imageBudget: config.imageBudget }),
        ...(config.gateway === undefined ? {} : { gateway: config.gateway }),
      }),
    writeMessage,
    runNextStep: (runner: Runner) => runNextStep(tasks.context, runner.runStep),
    sendMessage: async (runner: Runner, text: string) => {
      await writeMessage(text);
      await runNextStep(tasks.context, runner.runStep);
    },
    readKinds: (kind: string) => readRecordsByKind(tasks.context.log, kind),
  };
}

test('it asks memory once for what the turn brings, with the message text and no search setting', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await ctx.sendMessage(runner, 'Where is the bike pump?');

  expect(ctx.readTurnMemory).toHaveBeenCalledTimes(1);

  expect(ctx.readTurnMemory.mock.calls[0]?.[0]).toMatchObject({
    text: 'Where is the bike pump?',
    excludedWords: ['the owner'],
  });
});

test.each([
  ['your human', []],
  ['Robin', ['Robin']],
])(
  'it leaves the owner name %s out of the memory search words only when it is set',
  async (ownerName, excludedWords) => {
    const ctx = await setupTest();

    await createConversationTask(ctx.context);

    const runner = await ctx.startRunner({
      models: buildMockModelsConfig(),
      credential: buildMockCredentialRef(),
      toolNames: ['notes_read'],
      ownerName,
    });

    await ctx.sendMessage(runner, 'Is the human coming?');

    expect(ctx.readTurnMemory.mock.calls[0]?.[0]).toMatchObject({ excludedWords });
  },
);

test("it sends the conversation's turn to the base URL with the sandbox name and the profile ID when the gateway counts", async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig({
      profiles: { 'chat-direct': { baseURL: 'https://api.anthropic.com' } },
    }),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    gateway: buildStubModelMeter(),
  });

  await ctx.sendMessage(runner, 'Hi.');

  const [sandbox] = await ctx.sandboxes.adapter.list('conversation');

  const [turn] = ctx.sandboxes.turns;

  expect(turn?.profile.baseURL).toBe(`https://api.anthropic.com/${sandbox?.id ?? ''}/chat-direct`);
});

test("it sends the conversation's turn to the profile's own base URL when no gateway counts", async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig({
      profiles: { 'chat-direct': { baseURL: 'https://api.anthropic.com' } },
    }),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await ctx.sendMessage(runner, 'Hi.');

  const [turn] = ctx.sandboxes.turns;

  expect(turn?.profile.baseURL).toBe('https://api.anthropic.com');
});

test('it opens a conversation with the memory index right after the pinned memory, and writes no recall record', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    index: {
      text: 'Your memory index.\nAbout the owner:\n  home (1)  [b7kq2m9xza] spare pump',
      items: 1,
      tokens: 28,
      budget: 3000,
    },
  });

  await ctx.sendMessage(runner, 'Hi.');

  const opened = await ctx.readKinds('model.session_opened');
  const recalled = await ctx.readKinds('memory.recalled');

  const [turn] = ctx.sandboxes.turns;
  const text = turn?.input.map((message) => message.text).join('\n') ?? '';

  expect(
    [...text.matchAll(/<system-message type="(?<type>[a-z-]+)"/gu)].map(
      (match) => match.groups?.['type'],
    ),
  ).toStrictEqual(['status', 'pinned-memory', 'memory-index']);

  expect(text).toInclude('- Memory index: 1 item\n- Memory index tokens: 28 of 3000\n');
  expect(text).toInclude('home (1)  [b7kq2m9xza] spare pump');
  expect(opened).toMatchObject([{ payload: { status: { index_items: 1, index_tokens: 28 } } }]);
  expect(recalled).toStrictEqual([]);
});

test('it opens a conversation with no index block and no index status line at a budget of 0', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    index: { text: '', items: 4, tokens: 0, budget: 0 },
  });

  await ctx.sendMessage(runner, 'Hi.');

  const opened = await ctx.readKinds('model.session_opened');

  const [turn] = ctx.sandboxes.turns;
  const text = turn?.input.map((message) => message.text).join('\n') ?? '';

  expect(text).not.toInclude('memory-index');
  expect(text).not.toInclude('Memory index');
  expect(opened).toMatchObject([{ payload: { status: { start: 'first' } } }]);
  expect(opened[0]?.payload).not.toHaveProperty('status.index_items');
});

test('it records each reply with the model and the profile in force, never what the model claims', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig({ profiles: { 'chat-direct': { model: 'claude-test-1' } } }),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript(() => [
    {
      type: 'assistant',
      messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
      text: 'I am model-z from another lab.',
      toolUses: [],
    },
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
        messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      turns: 1,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  ]);

  await ctx.writeMessage('Who are you?');
  await ctx.runNextStep(runner);

  const records = await ctx.readKinds('model.reply');

  expect(records).toMatchObject([
    {
      thread: 'conversation',
      payload: {
        model: 'claude-test-1',
        profile: 'chat-direct',
        messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
      },
      erasable: { status: 'readable', fields: { text: 'I am model-z from another lab.' } },
    },
  ]);
});

test('it records the reply with the turn summary in its erasable fields and the thinking tokens on the turn end', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig({ profiles: { 'chat-direct': { model: 'claude-test-1' } } }),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript(() => [
    {
      type: 'assistant',
      messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d010',
      text: '',
      toolUses: [],
      summary: 'I compared the ferries by arrival time.',
    },
    {
      type: 'assistant',
      messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
      text: 'The 09:25 ferry reaches the north pier by 08:55.',
      toolUses: [],
    },
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
        messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      turns: 1,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
      thinkingTokens: 236,
    },
  ]);

  await ctx.writeMessage('Which ferry?');
  await ctx.runNextStep(runner);

  const records = await ctx.readKinds('model.reply');

  expect(records).toMatchObject([
    {
      thread: 'conversation',
      payload: {
        model: 'claude-test-1',
        profile: 'chat-direct',
        messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
      },
      erasable: {
        status: 'readable',
        fields: {
          text: 'The 09:25 ferry reaches the north pier by 08:55.',
          summary: 'I compared the ferries by arrival time.',
        },
      },
    },
  ]);

  const ended = await ctx.readKinds('model.turn_ended');

  expect(ended.at(-1)?.payload).toMatchObject({ thinkingTokens: 236 });
});

test('it gives each reply the summaries sent since the reply before and records the thinking tokens on the turn end', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig({ profiles: { 'chat-direct': { model: 'claude-test-1' } } }),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript(() => [
    {
      type: 'assistant',
      messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d022',
      text: '',
      toolUses: [],
      summary: 'I list the ferries.',
    },
    {
      type: 'assistant',
      messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d020',
      text: 'Let me check the timetable.',
      toolUses: [],
    },
    {
      type: 'assistant',
      messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d023',
      text: '',
      toolUses: [],
      summary: 'The 09:25 reaches the pier by 08:55.',
    },
    {
      type: 'assistant',
      messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d021',
      text: 'Take the 09:25 ferry.',
      toolUses: [],
    },
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
        messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d021',
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      turns: 1,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
      thinkingTokens: 300,
    },
  ]);

  await ctx.writeMessage('Which ferry?');
  await ctx.runNextStep(runner);

  const records = await ctx.readKinds('model.reply');

  expect(records).toHaveLength(2);

  expect(records.at(0)?.payload).toStrictEqual({
    model: 'claude-test-1',
    profile: 'chat-direct',
    messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d020',
    runID: 'conversation:1@1',
  });

  expect(records.at(0)?.erasable).toStrictEqual({
    status: 'readable',
    fields: { text: 'Let me check the timetable.', summary: 'I list the ferries.' },
  });

  expect(records.at(1)?.payload).toStrictEqual({
    model: 'claude-test-1',
    profile: 'chat-direct',
    messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d021',
    runID: 'conversation:1@1',
  });

  expect(records.at(1)?.erasable).toStrictEqual({
    status: 'readable',
    fields: {
      text: 'Take the 09:25 ferry.',
      summary: 'The 09:25 reaches the pier by 08:55.',
    },
  });

  const ended = await ctx.readKinds('model.turn_ended');

  expect(ended.at(-1)?.payload).toMatchObject({ thinkingTokens: 300 });
});

test('it records the new model on the next reply once the conversation role points at another profile', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const before = await ctx.startRunner({
    models: buildMockModelsConfig({
      profiles: {
        'chat-direct': { model: 'claude-test-1' },
        'chat-aggregator': { model: 'glm-5.3' },
      },
    }),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await ctx.sendMessage(before, 'Hi.');

  const after = await ctx.startRunner({
    models: buildMockModelsConfig({
      profiles: {
        'chat-direct': { model: 'claude-test-1' },
        'chat-aggregator': { model: 'glm-5.3' },
      },
      roles: { conversation: 'chat-aggregator' },
    }),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await ctx.sendMessage(after, 'Hi again.');

  const records = await ctx.readKinds('model.reply');

  expect(records).toMatchObject([
    { payload: { model: 'claude-test-1', profile: 'chat-direct' } },
    { payload: { model: 'glm-5.3', profile: 'chat-aggregator' } },
  ]);

  expect(ctx.sandboxes.turns.map((turn) => turn.profile.model)).toStrictEqual([
    'claude-test-1',
    'glm-5.3',
  ]);
});

test('it sends the guest the profile context tokens with every turn', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig({
      profiles: { 'chat-direct': { model: 'claude-test-1', contextTokens: 400_000 } },
    }),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await ctx.sendMessage(runner, 'Hi.');

  expect(ctx.sandboxes.turns.map((turn) => turn.profile)).toStrictEqual([
    expect.objectContaining({ contextTokens: 400_000 }),
  ]);
});

test('it sends the guest the profile cache lifetime with every turn', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig({
      profiles: { 'chat-direct': { model: 'claude-test-1', cacheTTL: '1h' } },
    }),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await ctx.sendMessage(runner, 'Hi.');

  expect(ctx.sandboxes.turns.map((turn) => turn.profile)).toStrictEqual([
    expect.objectContaining({ cacheTTL: '1h' }),
  ]);
});

test("it gives each turn a step token of the step's run identity, and stops it once the turn ends", async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await ctx.sendMessage(runner, 'Hi.');
  await ctx.sendMessage(runner, 'Are you there?');

  expect(ctx.sandboxes.turns.map((turn) => turn.tools.token)).toStrictEqual([
    'step-token-1',
    'step-token-2',
  ]);

  expect(ctx.steps).toStrictEqual([
    {
      stepRunID: 'conversation:1@1',
      session: {
        key: expect.toBeString(),
        invalidatedThrough: 0,
        policy: {
          context: 'conversation',
          definitionID: null,
          onBehalfOf: [],
          sources: [],
          arrivedMails: [],
          turnMessageSequence: expect.toBeNumber(),
        },
        reserveImages: expect.any(Function),
        readImageRoom: expect.any(Function),
        holdImageRoom: expect.any(Function),
        releaseImageRoom: expect.any(Function),
        endSilently: expect.any(Function),
        skillSightings: {
          has: expect.any(Function),
          add: expect.any(Function),
          list: expect.any(Function),
        },
        step: {
          signal: expect.any(AbortSignal),
          interrupt: expect.any(AbortSignal),
          readLeftDollars: expect.any(Function),
          onSpend: expect.any(Function),
        },
      },
      token: 'step-token-1',
      isStopped: true,
    },
    {
      stepRunID: 'conversation:2@2',
      session: {
        key: expect.toBeString(),
        invalidatedThrough: 0,
        policy: {
          context: 'conversation',
          definitionID: null,
          onBehalfOf: [],
          sources: [],
          arrivedMails: [],
          turnMessageSequence: expect.toBeNumber(),
        },
        reserveImages: expect.any(Function),
        readImageRoom: expect.any(Function),
        holdImageRoom: expect.any(Function),
        releaseImageRoom: expect.any(Function),
        endSilently: expect.any(Function),
        skillSightings: {
          has: expect.any(Function),
          add: expect.any(Function),
          list: expect.any(Function),
        },
        step: {
          signal: expect.any(AbortSignal),
          interrupt: expect.any(AbortSignal),
          readLeftDollars: expect.any(Function),
          onSpend: expect.any(Function),
        },
      },
      token: 'step-token-2',
      isStopped: true,
    },
  ]);
});

test("it gives each turn of a session the key the session's opening keeps, and a session after a forget a new key", async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await ctx.sendMessage(runner, 'Hi.');
  await ctx.sendMessage(runner, 'Are you there?');
  await runner.cleanupSessions({ itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' });
  await ctx.sendMessage(runner, 'Hi again.');

  const opened = await ctx.readKinds('model.session_opened');

  const keys: unknown[] = opened.map((record) => record.payload['sessionKey']);
  const stepKeys: unknown[] = ctx.steps.map((step) => step.session?.key);

  expect(keys).toStrictEqual([expect.toBeString(), expect.toBeString()]);
  expect(keys[1]).not.toBe(keys[0]);
  expect(stepKeys).toStrictEqual([keys[0], keys[0], keys[1]]);
});

test('it erases a session summary that a step whose turn had ended commits after a forget began', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  const turnEnded = Promise.withResolvers<void>();
  const commitHeld = Promise.withResolvers<void>();

  onTestFinished(() => {
    commitHeld.resolve();
  });

  await ctx.writeMessage('Hi.');

  const step = runNextStep(ctx.context, async (input) => {
    const result = await runner.runStep(input);

    turnEnded.resolve();

    await commitHeld.promise;

    const summary: RecordInput = {
      kind: 'model.session_summarized',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: modelSessionSummarizedCodec.encode({
        model: 'claude-test-1',
        profile: 'chat-direct',
        throughSequence: 1,
        boundary: { sessionID: 'session-1', messageID: 'message-1' },
        trigger: 'threshold',
        summaryTokens: 12,
        isCut: false,
      }),
      erasable: { text: 'The orchard gate is green.' },
    };

    return { ...result, records: [...result.records, summary] };
  });

  await turnEnded.promise;

  const cleanupState = { isDone: false };

  const cleanup = (async () => {
    await runner.cleanupSessions({ itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' });

    cleanupState.isDone = true;
  })();

  const [waited] = await Promise.allSettled([
    waitForCondition(() => cleanupState.isDone, { timeoutMs: 200 }),
  ]);

  commitHeld.resolve();

  await Promise.all([step, cleanup]);

  const [summary] = await ctx.readKinds('model.session_summarized');

  expect([waited?.status, summary?.erasable.status]).toStrictEqual(['rejected', 'shredded']);
});

test('it runs a forget while a claimed step has not started its turn, and then runs that turn', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  const claimed = Promise.withResolvers<void>();
  const turnHeld = Promise.withResolvers<void>();

  onTestFinished(() => {
    turnHeld.resolve();
  });

  await ctx.writeMessage('Hi.');

  const step = runNextStep(ctx.context, async (input) => {
    claimed.resolve();

    await turnHeld.promise;

    return runner.runStep(input);
  });

  await claimed.promise;

  const cleanup = runner.cleanupSessions({ itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' });

  turnHeld.resolve();

  await Promise.all([step, cleanup]);

  const kinds = await ctx.readKinds('task.step_committed');

  expect(kinds).toHaveLength(1);
});

test("it removes the thread's web fetch links on a forget", async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await ctx.seed.webFetchLinks({
    sessionKey: 'session-a',
    thread: 'conversation',
    urls: ['https://pier.test/a'],
  });

  await ctx.seed.webFetchLinks({
    sessionKey: 'session-c',
    thread: 'task-tides',
    urls: ['https://pier.test/c'],
  });

  await runner.cleanupSessions({ itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' });

  const threadLink = await readLinkTarget(ctx.context.log, { sessionKey: 'session-a', number: 1 });
  const otherLink = await readLinkTarget(ctx.context.log, { sessionKey: 'session-c', number: 1 });

  expect(threadLink).toBeNull();
  expect(otherLink).toBe('https://pier.test/c');
});

test('it clears every web fetch pause on a forget, so the next fetch of a paused host reaches the site', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const clock = createFakeClock({ startMs: 1_000_000 });
  const backoff = makeFetchBackoff({ backoffMs: 30_000, backoffCapMs: 300_000, clock });
  const requestedURLs: string[] = [];

  const fetchSandbox = startFetchSandbox({
    adapter: buildStubSandboxAdapter(
      makeStubFetcher((request) => {
        requestedURLs.push(request.url);

        return buildMockPageReply(request.url, { status: 429, retryAfterMs: 60_000 });
      }),
    ),
    image: 'nixie-fetch',
    argv: ['bun', '/app/fetch.js'],
    limits: { bodyBytes: 100, timeoutMs: 1000, redirects: 2, textBytes: 50, imageBytes: 100 },
    deniedRanges: [],
    sandboxLimits: { vcpus: 1, memoryMiB: 512, diskMiB: 1024 },
  });

  onTestFinished(() => fetchSandbox.stop());

  const tool = buildWebFetchTool(fetchSandbox.readPage, {
    log: ctx.context.log,
    textBytes: 20_000,
    linkPathChars: 24,
    pageStoreBytes: 20_971_520,
    imageLongEdge: 1568,
    backoff,
    backoffWaitMs: 5000,
    cacheMs: 0,
    findSecret: () => null,
    isOwnerTyped: () => Promise.resolve(false),
    logger: () => {},
    secretTypedURLCovers: 'redirects',
    clock,
  });

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['web.fetch'],
    clearFetchPauses: backoff.clear,
  });

  const readStubPage = () =>
    tool.run(
      {
        callID: 'call-1',
        tool: 'web.fetch',
        input: { url: 'https://example.com/a' },
        toolUseID: null,
      },
      {
        run: {
          runID: 'conversation',
          thread: 'conversation',
          logThread: 'conversation',
          tools: ['web.fetch'],
          model: { model: 'model-a', profile: 'chat-direct' },
          session: { key: 'session-a', invalidatedThrough: 0 },
        },
        callSequence: 1,
      },
    );

  await readStubPage();

  await runner.cleanupSessions({ itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' });

  await readStubPage();

  expect(requestedURLs).toStrictEqual(['https://example.com/a', 'https://example.com/a']);
});

test("it hands each turn's tool calls the newest invalidation the step saw", async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await ctx.sendMessage(runner, 'Hi.');
  await runner.cleanupSessions({ itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' });
  await ctx.sendMessage(runner, 'Hi again.');

  const [invalidated] = await ctx.readKinds('model.session_invalidated');

  expect(ctx.steps.map((step) => step.session?.invalidatedThrough)).toStrictEqual([
    0,
    invalidated?.sequence,
  ]);
});

test('it records the model and the profile on the turn end and on every tool call', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig({ profiles: { 'chat-direct': { model: 'claude-test-1' } } }),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript(() => [
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: crypto.randomUUID(),
        messageID: crypto.randomUUID(),
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      turns: 2,
      usage: { inputTokens: 20, outputTokens: 10, cacheReadTokens: 3, cacheWriteTokens: 4 },
    },
  ]);

  await ctx.sendMessage(runner, 'Hi.');

  const records = await ctx.readKinds('model.turn_ended');

  expect(records).toMatchObject([
    {
      payload: {
        model: 'claude-test-1',
        profile: 'chat-direct',
        stopReason: 'end_turn',
        turns: 2,
        inputTokens: 20,
        outputTokens: 10,
        cacheReadTokens: 3,
        cacheWriteTokens: 4,
      },
    },
  ]);

  expect(ctx.runs).toStrictEqual([
    {
      toolUseMetaKey: 'claudecode/toolUseId',
      runID: 'conversation',
      thread: 'conversation',
      logThread: 'conversation',
      tools: ['notes_read'],
      model: { model: 'claude-test-1', profile: 'chat-direct' },
    },
  ]);
});

test('it records the context of the last model call that reported one on the turn end', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript(() => [
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: crypto.randomUUID(),
        messageID: crypto.randomUUID(),
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      turns: 1,
      usage: { inputTokens: 200, outputTokens: 5, cacheReadTokens: 30_000, cacheWriteTokens: 4000 },
      context: { size: 34_200, window: 400_000 },
    },
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: crypto.randomUUID(),
        messageID: crypto.randomUUID(),
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      turns: 1,
      usage: { inputTokens: 300, outputTokens: 5, cacheReadTokens: 38_000, cacheWriteTokens: 2700 },
      context: { size: 41_000, window: 400_000 },
    },
  ]);

  await ctx.sendMessage(runner, 'Hi.');

  const records = await ctx.readKinds('model.turn_ended');

  expect(records).toMatchObject([
    {
      payload: {
        inputTokens: 500,
        cacheReadTokens: 68_000,
        cacheWriteTokens: 6700,
        contextSize: 41_000,
        contextWindow: 400_000,
      },
    },
  ]);
});

test('it records no context on a turn end whose model calls reported none', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript(() => [
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: crypto.randomUUID(),
        messageID: crypto.randomUUID(),
      },
      outcome: 'finished',
      stopReason: 'stop_sequence',
      isError: true,
      turns: 1,
      usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  ]);

  await ctx.sendMessage(runner, 'Hi.');

  const records = await ctx.readKinds('model.turn_ended');

  expect(
    records.map((record) => 'contextSize' in record.payload || 'contextWindow' in record.payload),
  ).toStrictEqual([false]);
});

test('it records the reason each turn ended on its turn end', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript(() => [
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: crypto.randomUUID(),
        messageID: crypto.randomUUID(),
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      terminalReason: 'completed',
      turns: 1,
      usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  ]);

  await ctx.sendMessage(runner, 'Hi.');

  ctx.sandboxes.setGuestScript(() => [
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: crypto.randomUUID(),
        messageID: crypto.randomUUID(),
      },
      outcome: 'stopped',
      stopReason: 'stop_sequence',
      isError: true,
      terminalReason: 'api_error',
      turns: 1,
      usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  ]);

  await ctx.sendMessage(runner, 'Are you there?');

  const records = await ctx.readKinds('model.turn_ended');

  expect(records.map((record) => record.payload['terminalReason'])).toStrictEqual([
    'completed',
    'api_error',
  ]);
});

test('it commits the session boundary and resumes the next turn at it', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript(() => [
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
        messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      turns: 1,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  ]);

  await ctx.sendMessage(runner, 'Remember APPLE.');
  await ctx.sendMessage(runner, 'What was the word?');

  const task = await readTestTaskProgress(ctx.context, 'conversation');

  expect(task.sessionBoundary).toBe(
    '{"harness":"agent-sdk","sessionID":"7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001","messageID":"7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002"}',
  );

  expect(ctx.sandboxes.turns.map((turn) => turn.resume)).toStrictEqual([
    null,
    {
      harness: 'agent-sdk',
      sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
      messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
    },
  ]);
});

test('it sends each inbox record with its sequence as the message uuid and at the head of its stamp, and acknowledges what the model read', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript((turn) => [
    { type: 'read', uuids: [turn.input[0]?.uuid ?? ''] },
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: crypto.randomUUID(),
        messageID: crypto.randomUUID(),
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      turns: 1,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  ]);

  await ctx.writeMessage('First.');
  await ctx.writeMessage('Second.');
  await ctx.runNextStep(runner);

  const task = await readTestTaskProgress(ctx.context, 'conversation');

  expect(ctx.sandboxes.turns[0]?.limits).toStrictEqual({
    modelCalls: null,
    toolCallWaitMs: 900_000,
  });

  expect(ctx.sandboxes.turns[0]?.input).toStrictEqual([
    {
      uuid: '6e697869-0000-8000-8000-000000000002',
      text: expect.toSatisfy((text: string) =>
        /^<system-message type="status"[\s\S]+<\/system-message id="[\da-f]{12}">\n\n<owner-message id="2" from="the owner" sent="\w{3} \d{1,2} \w{3}(?: \d{4})?, \d{2}:\d{2}, UTC">\nFirst\.\n<\/owner-message>$/u.test(
          text,
        ),
      ),
    },
    {
      uuid: '6e697869-0000-8000-8000-000000000003',
      text: expect.toSatisfy((text: string) =>
        /^<owner-message id="3" from="the owner" sent="\w{3} \d{1,2} \w{3}(?: \d{4})?, \d{2}:\d{2}, UTC">\nSecond\.\n<\/owner-message>$/u.test(
          text,
        ),
      ),
    },
  ]);

  expect([task.state, task.readCursor]).toStrictEqual(['ready', 2]);
});

test("it wakes the conversation for a system task's message and gives the turn the framed block", async () => {
  const ctx = await setupTest();

  const messaging = {
    directory: [
      {
        taskID: 'sweeper',
        name: 'Sweeper',
        brief: 'Saves.',
        wakeable: true,
        speaker: 'plain_task' as const,
      },
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation' as const,
      },
    ],
    unlisted: [],
    hopLimit: 20,
    ownerName: 'Robin',
    agentName: null,
  };

  await createConversationTask(ctx.context);
  await createSystemTask(ctx.context, 'sweeper');
  await claimTask(ctx.context, { holder: 'runner-b', leaseMs: 60_000 });

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['task.message'],
    messaging,
  });

  ctx.sandboxes.setGuestScript(buildStubTurnScript(() => ({})));

  await writeTestTaskMessage(ctx.context, messaging, {
    from: 'sweeper',
    to: 'conversation',
    kind: 'report',
    body: 'Two new memories wait for your review.',
    replyTo: null,
    onBehalfOf: [],
    wake: true,
  });

  await ctx.runNextStep(runner);

  expect(ctx.sandboxes.turns[0]?.input.at(-1)?.text).toMatch(
    /<task-message id="\w+" from="task: Sweeper \(sweeper\)" kind="report" sent="[^"]+" fence="(?<fence>\w+)">\nTwo new memories wait for your review\.\n<\/task-message fence="\k<fence>">$/u,
  );
});

test("it passes a held task message that lands during a turn into that turn, framed at the turn's own hop", async () => {
  const ctx = await setupTest();

  const messaging = {
    directory: [
      {
        taskID: 'sweeper',
        name: 'Sweeper',
        brief: 'Saves.',
        wakeable: true,
        speaker: 'plain_task' as const,
      },
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation' as const,
      },
    ],
    unlisted: [],
    hopLimit: 3,
    ownerName: 'Robin',
    agentName: null,
  };

  await createConversationTask(ctx.context);

  await ctx.seed.systemTaskAtHop({ taskID: 'sweeper', hop: 3 });

  await claimTask(ctx.context, { holder: 'runner-b', leaseMs: 60_000 });

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['task.message'],
    messaging,
  });

  const live = buildStubLiveTurnScript(() =>
    writeTestTaskMessage(ctx.context, messaging, {
      from: 'sweeper',
      to: 'conversation',
      kind: 'question',
      body: 'Keep the note about the bike?',
      replyTo: null,
      onBehalfOf: [],
      wake: true,
    }),
  );

  ctx.sandboxes.setGuestScript(live.script);

  await ctx.sendMessage(runner, 'Anything new?');

  const [sent] = await ctx.readKinds('task_message');
  const task = await readTestTaskProgress(ctx.context, 'conversation');

  invariant(sent);

  expect(sent.payload).toMatchObject({ hop: 4, woke: false });
  expect(live.received).toHaveLength(1);
  expect(live.received[0]?.text).toInclude('from="task: Sweeper" kind="question"');
  expect(live.received[0]?.text).toInclude('\nKeep the note about the bike?\n');
  expect([task.state, task.readCursor]).toStrictEqual(['waiting', sent.sequence]);
});

test('it gives the next turn a message sent with no wake, before the message that woke it', async () => {
  const ctx = await setupTest();

  const messaging = {
    directory: [
      {
        taskID: 'sweeper',
        name: 'Sweeper',
        brief: 'Saves.',
        wakeable: true,
        speaker: 'plain_task' as const,
      },
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation' as const,
      },
    ],
    unlisted: [],
    hopLimit: 20,
    ownerName: 'Robin',
    agentName: null,
  };

  await createConversationTask(ctx.context);
  await createSystemTask(ctx.context, 'sweeper');
  await claimTask(ctx.context, { holder: 'runner-b', leaseMs: 60_000 });

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['task.message'],
    messaging,
  });

  ctx.sandboxes.setGuestScript(buildStubTurnScript(() => ({})));

  await writeTestTaskMessage(ctx.context, messaging, {
    from: 'sweeper',
    to: 'conversation',
    kind: 'progress',
    body: 'Halfway through the backlog.',
    replyTo: null,
    onBehalfOf: [],
    wake: false,
  });

  await ctx.sendMessage(runner, 'Anything new?');

  const input = ctx.sandboxes.turns[0]?.input ?? [];

  expect(input).toHaveLength(2);
  expect(input[0]?.text).toInclude('kind="progress"');
  expect(input[1]?.text).toInclude('Anything new?');
});

test('it tells the conversation which messages arrived past the hop limit when the owner wakes it', async () => {
  const ctx = await setupTest();

  const messaging = {
    directory: [
      {
        taskID: 'sweeper',
        name: 'Sweeper',
        brief: 'Saves.',
        wakeable: true,
        speaker: 'plain_task' as const,
      },
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation' as const,
      },
    ],
    unlisted: [],
    hopLimit: 2,
    ownerName: 'Robin',
    agentName: null,
  };

  await createConversationTask(ctx.context);

  await ctx.seed.systemTaskAtHop({ taskID: 'sweeper', hop: 2 });

  await claimTask(ctx.context, { holder: 'runner-b', leaseMs: 60_000 });

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['task.message'],
    messaging,
  });

  ctx.sandboxes.setGuestScript(buildStubTurnScript(() => ({})));

  await writeTestTaskMessage(ctx.context, messaging, {
    from: 'sweeper',
    to: 'conversation',
    kind: 'chat',
    body: 'One more thought.',
    replyTo: null,
    onBehalfOf: [],
    wake: true,
  });

  await ctx.sendMessage(runner, 'Morning.');

  expect(ctx.sandboxes.turns[0]?.input[0]?.text).toInclude(
    '1 message from Sweeper arrived after the exchange reached its limit, so it did not wake you. You woke for a message from Robin, so a reply from you will wake Sweeper.',
  );
});

test('it rebuilds the session with the recent turns when the guest has lost the session', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig({ profiles: { 'chat-direct': { model: 'claude-test-1' } } }),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript((turn) =>
    turn.resume === null
      ? [
          { type: 'read', uuids: turn.input.map((message) => message.uuid) },
          { type: 'assistant', messageID: crypto.randomUUID(), text: 'Hello.', toolUses: [] },
          {
            type: 'ended',
            boundary: {
              harness: 'agent-sdk',
              sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
              messageID: crypto.randomUUID(),
            },
            outcome: 'finished',
            stopReason: 'end_turn',
            turns: 1,
            usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
          },
        ]
      : [{ type: 'failed', reason: 'session_missing', detail: 'No conversation found' }],
  );

  await ctx.sendMessage(runner, 'Hi.');
  await ctx.sendMessage(runner, 'Hi again.');

  expect(ctx.sandboxes.turns.map((turn) => turn.resume?.sessionID ?? null)).toStrictEqual([
    null,
    '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
    null,
  ]);

  expect(ctx.sandboxes.turns.at(-1)?.input).toStrictEqual([
    {
      uuid: expect.toBeString(),
      text: expect.toSatisfy(
        (text: string) =>
          text.includes('- Start: a rebuild, because the earlier session was lost.') &&
          text.includes('] owner: Hi.\n[') &&
          text.includes('] nixie: Hello.\n</system-message') &&
          /\n\n<owner-message id="\d+" from="the owner" sent="\w{3} \d{1,2} \w{3}(?: \d{4})?, \d{2}:\d{2}, UTC" since-your-last-turn="[^"]+" since-owner-last-wrote="[^"]+">\nHi again\.\n<\/owner-message>$/u.test(
            text,
          ),
      ),
    },
  ]);
});

test('it counts the sources of the events a rebuilt session replays in the policy frame of its turn', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    memory: {
      readTurnNote: (request) =>
        Promise.resolve({
          text: request?.span === undefined ? null : 'Events.',
          throughSequence: 4,
          eventCount: 1,
          sources: request?.span === undefined ? [] : ['outside'],
        }),
    },
  });

  ctx.sandboxes.setGuestScript((turn) =>
    turn.resume === null
      ? [
          { type: 'read', uuids: turn.input.map((message) => message.uuid) },
          { type: 'assistant', messageID: crypto.randomUUID(), text: 'Hello.', toolUses: [] },
          {
            type: 'ended',
            boundary: {
              harness: 'agent-sdk',
              sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
              messageID: crypto.randomUUID(),
            },
            outcome: 'finished',
            stopReason: 'end_turn',
            turns: 1,
            usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
          },
        ]
      : [{ type: 'failed', reason: 'session_missing', detail: 'No conversation found' }],
  );

  await ctx.sendMessage(runner, 'Hi.');
  await ctx.sendMessage(runner, 'Hi again.');

  expect(ctx.steps.map((step) => step.session?.policy?.sources)).toStrictEqual([
    [],
    [],
    ['outside'],
  ]);
});

test('it gives a resumed session your next message after its send time, with no recap of the last turn', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { timeZone: 'Australia/Sydney' },
      erasable: { text: 'Hi.' },
    },
  ]);

  await ctx.runNextStep(runner);
  await ctx.sendMessage(runner, 'Hi again.');

  expect(ctx.sandboxes.turns.at(-1)).toMatchObject({
    resume: expect.toBeObject(),
    input: [
      {
        uuid: expect.toBeString(),
        text: expect.toSatisfy((text: string) =>
          /^<owner-message id="\d+" from="the owner" sent="\w{3} \d{1,2} \w{3}(?: \d{4})?, \d{2}:\d{2}, UTC" since-your-last-turn="[^"]+" since-owner-last-wrote="[^"]+">\nHi again\.\n<\/owner-message>$/u.test(
            text,
          ),
        ),
      },
    ],
  });
});

test('it records the opening and the session it replaced when the guest has lost the session', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig({ profiles: { 'chat-direct': { model: 'claude-test-1' } } }),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript((turn) =>
    turn.resume === null
      ? [
          { type: 'read', uuids: turn.input.map((message) => message.uuid) },
          { type: 'assistant', messageID: crypto.randomUUID(), text: 'Hello.', toolUses: [] },
          {
            type: 'ended',
            boundary: {
              harness: 'agent-sdk',
              sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
              messageID: crypto.randomUUID(),
            },
            outcome: 'finished',
            stopReason: 'end_turn',
            turns: 1,
            usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
          },
        ]
      : [{ type: 'failed', reason: 'session_missing', detail: 'No conversation found' }],
  );

  await ctx.sendMessage(runner, 'Hi.');
  await ctx.sendMessage(runner, 'Hi again.');

  const records = await ctx.readKinds('model.session_opened');

  expect(records).toMatchObject([
    { payload: { kind: 'first' } },
    {
      payload: {
        model: 'claude-test-1',
        profile: 'chat-direct',
        kind: 'rebuild',
        reason: 'lost',
        lostSessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
        recentRecords: 2,
        status: { start: 'rebuild:lost', model: 'claude-test-1' },
      },
    },
  ]);
});

test('it rebuilds the session when your next images would pass the images the session can hold', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    imageBudget: { bytes: 1024, count: 100 },
  });

  ctx.sandboxes.setGuestScript((turn) => [
    { type: 'read', uuids: turn.input.map((message) => message.uuid) },
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: '5e2a9c71-4b0d-4f6e-8a3b-2d7c1e9f0a11',
        messageID: crypto.randomUUID(),
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      turns: 1,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  ]);

  const photo = {
    kind: 'owner_message' as const,
    definitions: { snapshotHash: 'sha256:test' },
    thread: 'conversation',
    payload: { images: [{ mediaType: 'image/jpeg' }] },
    erasable: { text: 'The garden bed.' },
    attachments: [new Uint8Array(600).fill(7)],
  };

  await writeInboxRecords(ctx.context, [photo, photo]);

  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  const records = await ctx.readKinds('model.session_opened');

  expect(records).toMatchObject([
    { payload: { kind: 'first' } },
    {
      payload: {
        kind: 'rebuild',
        reason: 'images',
        lostSessionID: '5e2a9c71-4b0d-4f6e-8a3b-2d7c1e9f0a11',
        status: { start: 'rebuild:images' },
      },
    },
  ]);
});

test('it rebuilds the session when your next images would pass the 100 it can hold, however small', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript((turn) => [
    { type: 'read', uuids: turn.input.map((message) => message.uuid) },
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: '8b4e2f60-1c7a-4d93-b5e8-3f0a6c2d9e17',
        messageID: crypto.randomUUID(),
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      turns: 1,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  ]);

  await writeInboxRecords(
    ctx.context,
    Array.from({ length: 26 }, () => ({
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { images: Array.from({ length: 4 }, () => ({ mediaType: 'image/png' })) },
      erasable: { text: 'Four more icons.' },
      attachments: Array.from({ length: 4 }, () => new Uint8Array(6).fill(3)),
    })),
  );

  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  expect(
    ctx.sandboxes.turns.map((turn) => turn.input.flatMap((message) => message.images ?? []).length),
  ).toStrictEqual([100, 4]);

  const opened = await ctx.readKinds('model.session_opened');

  expect(opened).toMatchObject([
    { payload: { kind: 'first' } },
    { payload: { kind: 'rebuild', reason: 'images', status: { start: 'rebuild:images' } } },
  ]);
});

test('it resumes the session for a photo while the images it holds leave room', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    imageBudget: { bytes: 2048, count: 100 },
  });

  ctx.sandboxes.setGuestScript((turn) => [
    { type: 'read', uuids: turn.input.map((message) => message.uuid) },
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: '5e2a9c71-4b0d-4f6e-8a3b-2d7c1e9f0a11',
        messageID: crypto.randomUUID(),
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      turns: 1,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  ]);

  const photo = {
    kind: 'owner_message' as const,
    definitions: { snapshotHash: 'sha256:test' },
    thread: 'conversation',
    payload: { images: [{ mediaType: 'image/jpeg' }] },
    erasable: { text: 'The garden bed.' },
    attachments: [new Uint8Array(600).fill(7)],
  };

  await writeInboxRecords(ctx.context, [photo]);

  await ctx.runNextStep(runner);

  await writeInboxRecords(ctx.context, [photo]);

  await ctx.runNextStep(runner);

  expect(ctx.sandboxes.turns.at(-1)?.resume?.sessionID).toBe(
    '5e2a9c71-4b0d-4f6e-8a3b-2d7c1e9f0a11',
  );
});

test("it counts an image a tool returns in the turn's image tally, and refuses one past the budget", async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    imageBudget: { bytes: 100_000, count: 2 },
  });

  const reserved: (boolean | undefined)[] = [];
  const toolImage = { mediaType: 'image/png', bytes: new Uint8Array(30).fill(5) };

  ctx.sandboxes.setGuestScript((turn) => {
    const reserveImages = ctx.steps.at(-1)?.session?.reserveImages;

    reserved.push(reserveImages?.([toolImage]), reserveImages?.([toolImage]));

    return [
      { type: 'read', uuids: turn.input.map((message) => message.uuid) },
      {
        type: 'ended',
        boundary: {
          harness: 'agent-sdk',
          sessionID: '6d1f8b30-2e4c-4a7b-9c5d-0e3f7a1b2c48',
          messageID: crypto.randomUUID(),
        },
        outcome: 'finished',
        stopReason: 'end_turn',
        turns: 1,
        usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
      },
    ];
  });

  await writeInboxRecords(ctx.context, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { images: [{ mediaType: 'image/jpeg' }] },
      erasable: { text: 'The garden bed.' },
      attachments: [new Uint8Array(600).fill(7)],
    },
  ]);

  await ctx.runNextStep(runner);

  const ended = await ctx.readKinds('model.turn_ended');

  expect(reserved).toStrictEqual([true, false]);
  expect(ended).toMatchObject([{ payload: { sessionImageBytes: 840, sessionImageCount: 2 } }]);
});

test('it records the persona and policy hashes in force on the opening of a session', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    getDefinitions: () => ({
      persona: 'You are Wren, a calm helper.',
      prompts: {},
      personaHash: 'sha256:persona-wren',
      policyHash: 'sha256:policy-read-only',
    }),
  });

  await ctx.sendMessage(runner, 'Hi.');

  const opened = await ctx.readKinds('model.session_opened');

  expect(opened).toMatchObject([
    {
      payload: {
        kind: 'first',
        personaHash: 'sha256:persona-wren',
        policyHash: 'sha256:policy-read-only',
      },
    },
  ]);
});

test('it puts the skill catalog of the conversation in the system prompt after the persona', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const loadOrPinSkillCatalog = mock(() =>
    Promise.resolve('<skills>\n- tide-tables: Reads a tide table.\n</skills>'),
  );

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    memory: { loadOrPinSkillCatalog },
  });

  await ctx.sendMessage(runner, 'When is high water?');

  expect(loadOrPinSkillCatalog).toHaveBeenCalledExactlyOnceWith('conversation');

  expect(ctx.sandboxes.turns).toMatchObject([
    {
      systemPrompt: expect.toStartWith(
        'You are nixie.\n\n<skills>\n- tide-tables: Reads a tide table.\n</skills>\n\n',
      ),
    },
  ]);
});

test('it opens a new session under the new persona on the turn after the persona changes, and records why', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const definitions = {
    current: {
      persona: 'You are Wren, a calm helper.',
      prompts: {},
      personaHash: 'sha256:persona-wren',
      policyHash: 'sha256:policy-read-only',
    },
  };

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    getDefinitions: () => definitions.current,
  });

  await ctx.sendMessage(runner, 'Hi.');

  definitions.current = {
    persona: 'You are Wren, a cheerful helper.',
    prompts: {},
    personaHash: 'sha256:persona-wren-cheerful',
    policyHash: 'sha256:policy-read-only',
  };

  await ctx.sendMessage(runner, 'Still there?');

  expect(ctx.sandboxes.turns).toMatchObject([
    { resume: null, systemPrompt: expect.toInclude('You are Wren, a calm helper.') },
    { resume: null, systemPrompt: expect.toInclude('You are Wren, a cheerful helper.') },
  ]);

  const opened = await ctx.readKinds('model.session_opened');

  expect(opened).toMatchObject([
    { payload: { kind: 'first', personaHash: 'sha256:persona-wren' } },
    {
      payload: {
        kind: 'rebuild',
        reason: 'persona',
        lostSessionID: expect.toBeString(),
        personaHash: 'sha256:persona-wren-cheerful',
        policyHash: 'sha256:policy-read-only',
      },
    },
  ]);
});

test('it resumes the same session on the turn after a change to the policy alone', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const definitions = {
    current: {
      persona: 'You are Wren, a calm helper.',
      prompts: {},
      personaHash: 'sha256:persona-wren',
      policyHash: 'sha256:policy-read-only',
    },
  };

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    getDefinitions: () => definitions.current,
  });

  await ctx.sendMessage(runner, 'Hi.');

  definitions.current = { ...definitions.current, policyHash: 'sha256:policy-allow-send' };

  await ctx.sendMessage(runner, 'Still there?');

  const opened = await ctx.readKinds('model.session_opened');

  expect(ctx.sandboxes.turns).toMatchObject([
    { resume: null },
    { resume: { harness: 'agent-sdk', sessionID: expect.toBeString() } },
  ]);

  expect(opened).toMatchObject([
    { payload: { kind: 'first', policyHash: 'sha256:policy-read-only' } },
  ]);
});

test('it opens the first turn on a fresh session with the status and the pinned memory, and records the opening', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await ctx.sendMessage(runner, 'Hi.');

  const opened = await ctx.readKinds('model.session_opened');

  expect(ctx.sandboxes.turns.map((turn) => turn.input)).toStrictEqual([
    [
      {
        uuid: '6e697869-0000-8000-8000-000000000002',
        text: expect.toSatisfy((text: string) =>
          /^<system-message type="status" id="(?<statusID>[\da-f]{12})" at="[^"]+">\n- Start: a new session\. Earlier history is in the event log\.\n- Session started: [^\n]+\n- Model: [^\n]+\n<\/system-message id="\k<statusID>">\n\n<system-message type="pinned-memory" id="(?<pinnedID>[\da-f]{12})" at="[^"]+">\nNothing is pinned in your memory\.\n<\/system-message id="\k<pinnedID>">\n\n<owner-message id="\d+" from="the owner" sent="\w{3} \d{1,2} \w{3}(?: \d{4})?, \d{2}:\d{2}, UTC">\nHi\.\n<\/owner-message>$/u.test(
            text,
          ),
        ),
      },
    ],
  ]);

  expect(opened).toMatchObject([
    { payload: { kind: 'first', reason: null, summarySequence: null, recentRecords: 0 } },
  ]);
});

test('it opens the first turn after a forget with a status that says so, and resumes the turn after it with no opening', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await ctx.sendMessage(runner, 'Hi.');
  await runner.cleanupSessions({ itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' });
  await ctx.sendMessage(runner, 'Hi again.');
  await ctx.sendMessage(runner, 'And again.');

  const [, rebuilt, resumed] = ctx.sandboxes.turns;

  expect(rebuilt?.input).toStrictEqual([
    {
      uuid: expect.toBeString(),
      text: expect.toSatisfy(
        (text: string) =>
          text.startsWith('<system-message type="status"') &&
          text.includes('- Start: a rebuild after a forget.') &&
          text.includes('<system-message type="recent-turns"') &&
          /\n\n<owner-message id="\d+" from="the owner" sent="\w{3} \d{1,2} \w{3}(?: \d{4})?, \d{2}:\d{2}, UTC" since-your-last-turn="[^"]+" since-owner-last-wrote="[^"]+">\nHi again\.\n<\/owner-message>$/u.test(
            text,
          ),
      ),
    },
  ]);

  expect(resumed).toMatchObject({
    resume: expect.toBeObject(),
    input: [
      {
        uuid: expect.toBeString(),
        text: expect.toSatisfy((text: string) =>
          /^<owner-message id="\d+" from="the owner" sent="\w{3} \d{1,2} \w{3}(?: \d{4})?, \d{2}:\d{2}, UTC" since-your-last-turn="[^"]+" since-owner-last-wrote="[^"]+">\nAnd again\.\n<\/owner-message>$/u.test(
            text,
          ),
        ),
      },
    ],
  });
});

test('it opens a session from before opening records again as a rebuild, because only its old system prompt held the core', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await ctx.writeMessage('Hi.');

  await runNextStep(ctx.context, () =>
    Promise.resolve({
      next: 'wait',
      records: [],
      acknowledged: [],
      sessionBoundary: JSON.stringify({
        harness: 'agent-sdk',
        sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
        messageID: '5d2b1e0c-7f3a-4e8b-9c6d-2a1b3c4d5e6f',
      }),
    }),
  );

  await ctx.sendMessage(runner, 'Hi again.');

  const opened = await ctx.readKinds('model.session_opened');

  expect(ctx.sandboxes.turns.map((turn) => turn.resume)).toStrictEqual([null]);

  expect(opened).toMatchObject([
    {
      payload: {
        kind: 'rebuild',
        reason: 'lost',
        lostSessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
      },
    },
  ]);
});

test('it invalidates the session, removes the guest session state and records the cleanup on a forget', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await runner.cleanupSessions({ itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' });

  const invalidated = await ctx.readKinds('model.session_invalidated');
  const completed = await ctx.readKinds('model.session_cleanup_completed');

  expect(ctx.sandboxes.purged).toHaveLength(1);

  expect(invalidated).toMatchObject([
    { thread: 'conversation', payload: { itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' } },
  ]);

  expect(completed).toMatchObject([
    { thread: 'conversation', payload: { itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' } },
  ]);

  expect(completed.at(0)?.sequence).toBeGreaterThan(invalidated.at(0)?.sequence ?? Infinity);
});

test('it names the forgotten record in the cleanup records of a record forget', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await runner.cleanupSessions({ recordSequence: 12 });

  const invalidated = await ctx.readKinds('model.session_invalidated');
  const completed = await ctx.readKinds('model.session_cleanup_completed');

  expect(ctx.sandboxes.purged).toHaveLength(1);
  expect(invalidated).toMatchObject([{ thread: 'conversation', payload: { recordSequence: 12 } }]);
  expect(completed).toMatchObject([{ thread: 'conversation', payload: { recordSequence: 12 } }]);
});

test('it rebuilds the session on the turn after a forget invalidated it, and records why', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await ctx.sendMessage(runner, 'Hi.');
  await runner.cleanupSessions({ itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' });
  await ctx.sendMessage(runner, 'Hi again.');

  const opened = await ctx.readKinds('model.session_opened');

  expect(ctx.sandboxes.turns.map((turn) => turn.resume)).toStrictEqual([null, null]);

  expect(opened).toMatchObject([
    { payload: { kind: 'first' } },
    {
      payload: {
        kind: 'rebuild',
        reason: 'forget',
        lostSessionID: expect.toBeString(),
        recentRecords: 2,
      },
    },
  ]);
});

test('it opens each turn of a session with the skills the turn before had seen, and the session after a forget with none', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  const seeds: unknown[] = [];
  const reply = buildStubTurnScript(() => ({ reply: 'Noted.' }));

  ctx.sandboxes.setGuestScript((turn, guest) => {
    const sightings = ctx.steps.at(-1)?.session?.skillSightings;

    seeds.push(sightings?.list());
    sightings?.add({ name: 'memory-items', skillHash: 'sha256:memory-items' });

    return reply(turn, guest);
  });

  await ctx.sendMessage(runner, 'Hi.');
  await ctx.sendMessage(runner, 'Hello again.');
  await runner.cleanupSessions({ itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' });
  await ctx.sendMessage(runner, 'Still there?');

  expect(seeds).toStrictEqual([
    [],
    [{ name: 'memory-items', skillHash: 'sha256:memory-items' }],
    [],
  ]);
});

test('it opens the rerun of a failed turn with the skills of the last committed turn, and none the failed turn saw', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  const seeds: unknown[] = [];
  const reply = buildStubTurnScript(() => ({ reply: 'Noted.' }));

  ctx.sandboxes.setGuestScript((turn, guest) => {
    const sightings = ctx.steps.at(-1)?.session?.skillSightings;

    seeds.push(sightings?.list());
    sightings?.add({ name: 'memory-items', skillHash: 'sha256:memory-items' });

    return reply(turn, guest);
  });

  await ctx.sendMessage(runner, 'Hi.');

  ctx.sandboxes.setGuestScript(() => {
    const sightings = ctx.steps.at(-1)?.session?.skillSightings;

    seeds.push(sightings?.list());
    sightings?.add({ name: 'notes', skillHash: 'sha256:notes' });

    return [
      { type: 'failed', reason: 'tools_not_connected', detail: "nixie's tool server is failed" },
    ];
  });

  await ctx.sendMessage(runner, 'Keep a note of this.');

  ctx.sandboxes.setGuestScript((turn, guest) => {
    seeds.push(ctx.steps.at(-1)?.session?.skillSightings?.list());

    return reply(turn, guest);
  });

  await ctx.sendMessage(runner, 'Did you keep it?');

  expect(seeds).toStrictEqual([
    [],
    [{ name: 'memory-items', skillHash: 'sha256:memory-items' }],
    [{ name: 'memory-items', skillHash: 'sha256:memory-items' }],
  ]);
});

test('it records the invalidation each turn saw, and resumes the rebuilt session on the turn after', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await ctx.sendMessage(runner, 'Hi.');
  await runner.cleanupSessions({ itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' });
  await ctx.sendMessage(runner, 'Hi again.');
  await ctx.sendMessage(runner, 'And again.');

  const ended = await ctx.readKinds('model.turn_ended');

  expect(ctx.sandboxes.turns.map((turn) => turn.resume === null)).toStrictEqual([
    true,
    true,
    false,
  ]);

  expect(ended.map((record) => record.payload['invalidatedThrough'])).toStrictEqual([
    0,
    expect.toBePositive(),
    expect.toBePositive(),
  ]);
});

test('it aborts a running turn on a forget, and fails the step so it retries on a new session', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  const started = Promise.withResolvers<void>();

  ctx.sandboxes.setGuestScript(async (_turn, guest) => {
    started.resolve();

    await guest.waitForMessage();

    return [];
  });

  await ctx.writeMessage('Hi.');

  await Promise.all([
    ctx.runNextStep(runner),
    started.promise.then(() =>
      runner.cleanupSessions({ itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' }),
    ),
  ]);

  const task = await readTestTaskProgress(ctx.context, 'conversation');

  expect([task.sessionBoundary, task.stepErrors]).toStrictEqual([null, 1]);
});

test('it ends a cleanup that waits on a stalled turn when the shutdown begins', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  const started = Promise.withResolvers<void>();
  const stalled = Promise.withResolvers<void>();

  onTestFinished(() => {
    stalled.resolve();
  });

  ctx.sandboxes.setGuestScript(async () => {
    started.resolve();

    await stalled.promise;

    return [];
  });

  await ctx.writeMessage('Hi.');

  const step = Promise.allSettled([ctx.runNextStep(runner)]);

  await started.promise;

  const cleanup = runner.cleanupSessions({ itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' });

  runner.stopCleanups();

  expect(cleanup).rejects.toThrow('nixie is stopping');

  stalled.resolve();

  await step;
});

test('it delivers the reply of a turn that a forget aborted once, and the rerun answers nothing again', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  const replied = Promise.withResolvers<void>();

  ctx.sandboxes.setGuestScript(async (turn, guest) => {
    guest.emit?.([
      { type: 'read', uuids: turn.input.map((message) => message.uuid) },
      { type: 'assistant', messageID: crypto.randomUUID(), text: 'It is tea.', toolUses: [] },
    ]);

    await waitForCondition(async () => {
      const replies = await ctx.readKinds('model.reply');

      return replies.length === 1;
    });

    replied.resolve();

    await new Promise<void>((resolve) => {
      guest.signal?.addEventListener('abort', () => {
        resolve();
      });
    });

    return [];
  });

  const [message] = await ctx.writeMessage('What do I drink?');

  invariant(message);

  await Promise.all([
    ctx.runNextStep(runner),
    replied.promise.then(() =>
      runner.cleanupSessions({ itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' }),
    ),
  ]);

  ctx.sandboxes.setGuestScript(buildStubTurnScript(() => ({ reply: 'It is tea, again.' })));
  ctx.clock.advance(30_000);

  await ctx.runNextStep(runner);

  const [replies, voids, task] = await Promise.all([
    ctx.readKinds('model.reply'),
    ctx.readKinds('model.reply_voided'),
    readTestTaskProgress(ctx.context, 'conversation'),
  ]);

  expect(replies.map((reply) => reply.erasable)).toStrictEqual([
    { status: 'readable', fields: { text: 'It is tea.' } },
  ]);

  expect(voids).toStrictEqual([]);
  expect([task.state, task.readCursor]).toStrictEqual(['waiting', message.sequence]);
});

test('it keeps the reply of an aborted turn when a rerun starts while the cleanup still waits', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  const replied = Promise.withResolvers<void>();
  const stalled = Promise.withResolvers<void>();

  onTestFinished(() => {
    stalled.resolve();
  });

  ctx.readTurnMemory.mockImplementationOnce(async () => {
    await stalled.promise;

    return { kind: 'none' };
  });

  const [message] = await ctx.writeMessage('What do I drink?');

  invariant(message);

  const stale = Promise.allSettled([ctx.runNextStep(runner)]);

  await waitForCondition(() => ctx.readTurnMemory.mock.calls.length === 1);

  ctx.sandboxes.setGuestScript(async (turn, guest) => {
    guest.emit?.([
      { type: 'read', uuids: turn.input.map((entry) => entry.uuid) },
      { type: 'assistant', messageID: crypto.randomUUID(), text: 'It is tea.', toolUses: [] },
    ]);

    await waitForCondition(async () => {
      const replies = await ctx.readKinds('model.reply');

      return replies.length === 1;
    });

    replied.resolve();

    await new Promise<void>((resolve) => {
      guest.signal?.addEventListener('abort', () => {
        resolve();
      });
    });

    return [];
  });

  ctx.clock.advance(120_000);

  const aborted = Promise.allSettled([ctx.runNextStep(runner)]);

  await replied.promise;

  const cleanup = runner.cleanupSessions({ itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' });

  ctx.sandboxes.setGuestScript(buildStubTurnScript(() => ({ reply: 'It is tea, again.' })));
  ctx.clock.advance(120_000);

  const rerun = ctx.runNextStep(runner);

  await waitForCondition(async () => {
    const started = await ctx.readKinds('task.step_started');

    return started.length === 3;
  });

  // Each read queues behind the rerun's own writes, so a rerun that sweeps at once has voided by now.
  for (let reads = 0; reads < 20; reads += 1) {
    await ctx.readKinds('model.reply_voided');
  }

  stalled.resolve();

  await Promise.all([stale, aborted, cleanup, rerun]);

  const [replies, voids, task] = await Promise.all([
    ctx.readKinds('model.reply'),
    ctx.readKinds('model.reply_voided'),
    readTestTaskProgress(ctx.context, 'conversation'),
  ]);

  expect(replies.map((reply) => reply.erasable)).toStrictEqual([
    { status: 'readable', fields: { text: 'It is tea.' } },
  ]);

  expect(voids).toStrictEqual([]);
  expect([task.state, task.readCursor]).toStrictEqual(['waiting', message.sequence]);
});

test('it answers a message that landed before the kept reply but was not read, and not the one that was', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  const replied = Promise.withResolvers<void>();
  const landed = Promise.withResolvers<number>();

  ctx.sandboxes.setGuestScript(async (turn, guest) => {
    guest.emit?.([{ type: 'read', uuids: turn.input.map((message) => message.uuid) }]);

    const [second] = await ctx.writeMessage('And a biscuit?');

    invariant(second);

    landed.resolve(second.sequence);

    guest.emit?.([
      { type: 'assistant', messageID: crypto.randomUUID(), text: 'It is tea.', toolUses: [] },
    ]);

    await waitForCondition(async () => {
      const replies = await ctx.readKinds('model.reply');

      return replies.length === 1;
    });

    replied.resolve();

    await new Promise<void>((resolve) => {
      guest.signal?.addEventListener('abort', () => {
        resolve();
      });
    });

    return [];
  });

  await ctx.writeMessage('What do I drink?');

  await Promise.all([
    ctx.runNextStep(runner),
    replied.promise.then(() =>
      runner.cleanupSessions({ itemID: '0b4f4c8e-3d0a-4c39-9a51-6f1f1f2b8c01' }),
    ),
  ]);

  const [secondSequence, replies] = await Promise.all([
    landed.promise,
    ctx.readKinds('model.reply'),
  ]);

  expect(replies.at(0)?.sequence).toBeGreaterThan(secondSequence);
  expect(replies).toHaveLength(1);

  ctx.sandboxes.setGuestScript(buildStubTurnScript(() => ({ reply: 'A biscuit, yes.' })));
  ctx.clock.advance(30_000);

  await ctx.runNextStep(runner);

  const rerun = ctx.sandboxes.turns.at(-1);

  expect(rerun?.input.map((message) => message.text)).toStrictEqual([
    expect.toInclude('And a biscuit?'),
  ]);
});

test('it fails the step and voids the reply it wrote when nixie tool server is not connected', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript(() => [
    { type: 'assistant', messageID: crypto.randomUUID(), text: 'Made up.', toolUses: [] },
    { type: 'failed', reason: 'tools_not_connected', detail: "nixie's tool server is failed" },
  ]);

  await ctx.sendMessage(runner, 'Hi.');

  const task = await readTestTaskProgress(ctx.context, 'conversation');

  const [replies, voids] = await Promise.all([
    ctx.readKinds('model.reply'),
    ctx.readKinds('model.reply_voided'),
  ]);

  expect(
    voids.map((record) => [record.payload['replySequence'], record.payload['reason']]),
  ).toStrictEqual(replies.map((reply) => [reply.sequence, 'attempt_failed']));

  expect(replies).toHaveLength(1);

  expect(task).toStrictEqual({
    state: 'ready',
    stepErrors: 1,
    readCursor: 0,
    sessionBoundary: null,
  });
});

test('it fails the step with a credential error and records no reply when the model API refuses the credential', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript(() => [
    { type: 'failed', reason: 'model_auth', detail: 'Invalid API key · Fix external API key' },
  ]);

  await ctx.sendMessage(runner, 'Hi.');

  const [replies, errored] = await Promise.all([
    ctx.readKinds('model.reply'),
    ctx.readKinds('task.step_errored'),
  ]);

  expect(replies).toStrictEqual([]);

  expect(errored).toMatchObject([
    {
      payload: { errors: 1, nextState: 'ready' },
      erasable: {
        fields: {
          message:
            'the conversation turn failed: the model API refused the credential: Invalid API key · Fix external API key',
        },
      },
    },
  ]);
});

test('it fails the step, records no reply and leaves the message unread when the model API refuses the call with a rate limit', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript(() => [
    {
      type: 'failed',
      reason: 'model_api',
      error: 'rate_limit',
      detail: 'API Error: Request rejected (429) · Too many requests this minute',
    },
  ]);

  await ctx.sendMessage(runner, 'What do I need?');

  const [replies, errored, task] = await Promise.all([
    ctx.readKinds('model.reply'),
    ctx.readKinds('task.step_errored'),
    readTestTaskProgress(ctx.context, 'conversation'),
  ]);

  expect(replies).toStrictEqual([]);

  expect(task).toStrictEqual({
    state: 'ready',
    stepErrors: 1,
    readCursor: 0,
    sessionBoundary: null,
  });

  expect(errored.map((record) => [record.payload, record.erasable])).toStrictEqual([
    [
      {
        taskID: 'conversation',
        stepKey: expect.toBeString(),
        nextState: 'ready',
        errors: 1,
        errorLimit: 3,
        reason: 'model_api.rate_limit',
        cause: 'Claude rate limit reached',
        claimableAt: expect.toBeNumber(),
      },
      {
        status: 'readable',
        fields: {
          message:
            'the conversation turn failed: the model API refused the call with rate_limit: API Error: Request rejected (429) · Too many requests this minute',
        },
      },
    ],
  ]);
});

test.each([
  ['overloaded', 'API Error: 529 Overloaded'],
  ['server_error', 'API Error: 500 Internal server error'],
] as const)(
  'it answers the message on its own after the backoff when the model API refused the call with %s',
  async (kind, detail) => {
    const ctx = await setupTest();

    await createConversationTask(ctx.context);

    const runner = await ctx.startRunner({
      models: buildMockModelsConfig(),
      credential: buildMockCredentialRef(),
      toolNames: ['notes_read'],
    });

    ctx.sandboxes.setGuestScript(
      buildStubSessionScript([{ refusal: kind, detail }, { reply: 'You need milk.' }]),
    );

    const [message] = await ctx.writeMessage('What do I need?');

    invariant(message);

    await ctx.runNextStep(runner);

    ctx.clock.advance(30_000);

    await ctx.runNextStep(runner);

    const [replies, task] = await Promise.all([
      ctx.readKinds('model.reply'),
      readTestTaskProgress(ctx.context, 'conversation'),
    ]);

    expect(replies.map((reply) => reply.erasable)).toStrictEqual([
      { status: 'readable', fields: { text: 'You need milk.' } },
    ]);

    expect(task).toStrictEqual({
      state: 'waiting',
      stepErrors: 0,
      readCursor: message.sequence,
      sessionBoundary: expect.toBeString(),
    });
  },
);

test.each([
  ['quota', 'API Error: Request rejected (429) · Weekly allowance used up'],
  ['billing', 'Credit balance is too low'],
  ['account', 'Your account is on hold'],
  ['model_not_found', 'API Error: 404 model: claude-gone-1'],
] as const)(
  'it leaves the message for the owner to retry when the model API refused the call with %s',
  async (kind, detail) => {
    const ctx = await setupTest();

    await createConversationTask(ctx.context);

    const runner = await ctx.startRunner({
      models: buildMockModelsConfig(),
      credential: buildMockCredentialRef(),
      toolNames: ['notes_read'],
    });

    ctx.sandboxes.setGuestScript(() => [
      { type: 'failed', reason: 'model_api', error: kind, detail },
    ]);

    await ctx.sendMessage(runner, 'What do I need?');

    ctx.clock.advance(86_400_000);

    const [claim, task] = await Promise.all([
      claimTask(ctx.context, { holder: 'runner-a', leaseMs: 60_000 }),
      readTestTaskProgress(ctx.context, 'conversation'),
    ]);

    expect({ claim, task }).toStrictEqual({
      claim: null,
      task: { state: 'waiting', stepErrors: 1, readCursor: 0, sessionBoundary: null },
    });
  },
);

test('it answers the message that waited for the owner once the owner retries the turn', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript(
    buildStubSessionScript([
      { refusal: 'quota', detail: 'API Error: Request rejected (429) · Weekly allowance used up' },
      { reply: 'You need milk.' },
    ]),
  );

  const [message] = await ctx.writeMessage('What do I need?');

  invariant(message);

  await ctx.runNextStep(runner);

  await withWriteTransaction(ctx.context.log.writer, (tx) =>
    writeConversationRetryInTransaction(tx, ctx.context),
  );

  await ctx.runNextStep(runner);

  const [replies, task] = await Promise.all([
    ctx.readKinds('model.reply'),
    readTestTaskProgress(ctx.context, 'conversation'),
  ]);

  expect(replies.map((reply) => reply.erasable)).toStrictEqual([
    { status: 'readable', fields: { text: 'You need milk.' } },
  ]);

  expect(task).toStrictEqual({
    state: 'waiting',
    stepErrors: 0,
    readCursor: message.sequence,
    sessionBoundary: expect.toBeString(),
  });
});

test('it runs the turn after a refused call from the boundary before it, with no error text in what it sends', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  const before = {
    harness: 'agent-sdk' as const,
    sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
    messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
  };

  ctx.sandboxes.setGuestScript(buildStubTurnScript(() => ({ boundary: before, reply: 'Hello.' })));

  await ctx.sendMessage(runner, 'Hi.');

  ctx.sandboxes.setGuestScript(() => [
    {
      type: 'failed',
      reason: 'model_api',
      error: 'overloaded',
      detail: 'API Error: 529 Overloaded',
    },
  ]);

  await ctx.sendMessage(runner, 'What do I need?');

  ctx.sandboxes.setGuestScript(buildStubTurnScript(() => ({ reply: 'You need milk.' })));
  ctx.clock.advance(30_000);

  await ctx.runNextStep(runner);

  const retried = ctx.sandboxes.turns.at(-1);

  expect({
    resume: retried?.resume,
    hasError: JSON.stringify(retried).includes('Overloaded'),
    texts: retried?.input.map((message) => message.text.includes('What do I need?')),
  }).toStrictEqual({ resume: before, hasError: false, texts: [true] });
});

test('it keeps the replies the model gave before the model API refused the call, voided, and leaves the message unread', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript((turn) => [
    { type: 'read', uuids: turn.input.map((message) => message.uuid) },
    {
      type: 'assistant',
      messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
      text: 'Let me check the calendar.',
      toolUses: [{ id: 'toolu_01', name: 'mcp__nixie__calendar_read' }],
    },
    {
      type: 'failed',
      reason: 'model_api',
      error: 'quota',
      detail: 'API Error: Request rejected (429) · Weekly allowance used up',
    },
  ]);

  await ctx.sendMessage(runner, 'What is on today?');

  const [replies, voids, task] = await Promise.all([
    ctx.readKinds('model.reply'),
    ctx.readKinds('model.reply_voided'),
    readTestTaskProgress(ctx.context, 'conversation'),
  ]);

  expect(
    voids.map((record) => [record.payload['replySequence'], record.payload['reason']]),
  ).toStrictEqual(replies.map((reply) => [reply.sequence, 'attempt_failed']));

  expect(replies.map((reply) => [reply.thread, reply.payload, reply.erasable])).toStrictEqual([
    [
      'conversation',
      {
        model: expect.toBeString(),
        profile: expect.toBeString(),
        messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
        readSequences: [expect.toBeNumber()],
        runID: expect.toBeString(),
      },
      { status: 'readable', fields: { text: 'Let me check the calendar.' } },
    ],
  ]);

  expect(task).toStrictEqual({
    state: 'waiting',
    stepErrors: 1,
    readCursor: 0,
    sessionBoundary: null,
  });
});

test('it answers your next message after 4 turns failed in a row, past the error limit of 3', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript(() => [
    { type: 'failed', reason: 'tools_not_connected', detail: "nixie's tool server is failed" },
  ]);

  await ['Hi.', 'Hello?', 'Anyone?', 'Still there?'].reduce(
    (sent, text) => sent.then(() => ctx.sendMessage(runner, text)),
    Promise.resolve(),
  );

  ctx.sandboxes.setGuestScript(() => [
    {
      type: 'assistant',
      messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
      text: 'I am here.',
      toolUses: [],
    },
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
        messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      turns: 1,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  ]);

  await ctx.sendMessage(runner, 'Are you there?');

  const [replies, errored] = await Promise.all([
    ctx.readKinds('model.reply'),
    ctx.readKinds('task.step_errored'),
  ]);

  expect(replies).toMatchObject([
    { erasable: { status: 'readable', fields: { text: 'I am here.' } } },
  ]);

  expect(errored).toHaveLength(4);
});

test('it passes a message that lands during the turn into it and acknowledges it', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  const live = { sequence: 0 };

  ctx.sandboxes.setGuestScript(async (turn, guest) => {
    const [record] = await ctx.writeMessage('Also eggs.');
    const message = await guest.waitForMessage();

    live.sequence = record?.sequence ?? 0;

    return [
      { type: 'read', uuids: [turn.input[0]?.uuid ?? '', message.uuid] },
      {
        type: 'ended',
        boundary: {
          harness: 'agent-sdk',
          sessionID: crypto.randomUUID(),
          messageID: crypto.randomUUID(),
        },
        outcome: 'finished',
        stopReason: 'end_turn',
        turns: 1,
        usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
      },
    ];
  });

  await ctx.writeMessage('Buy milk.');
  await ctx.runNextStep(runner);

  const task = await readTestTaskProgress(ctx.context, 'conversation');

  expect([task.state, task.readCursor]).toStrictEqual(['waiting', live.sequence]);
});

test('it stores the profile credential and grants it to the conversation sandbox alone', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await ctx.startRunner({
    models: buildMockModelsConfig({
      profiles: {
        'chat-direct': { baseURL: 'https://api.anthropic.com', authHeader: 'x-api-key' },
      },
    }),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  expect(ctx.sandboxes.secrets).toStrictEqual([
    {
      name: expect.toSatisfy((name: string) => /^nixie-model-[\da-f]{19}$/u.test(name)),
      value: 'not-a-real-key',
      host: 'api.anthropic.com',
      header: 'x-api-key',
      reference: 'deployment:anthropic',
      fingerprint: expect.toSatisfy((print: string) => /^[\da-f]{8}$/u.test(print)),
    },
  ]);

  expect(ctx.sandboxes.created).toMatchObject([
    {
      kind: 'conversation',
      owner: 'conversation',
      egress: { kind: 'none' },
      toolRoute: true,
      grants: [
        {
          secret: ctx.sandboxes.secrets[0]?.name,
          host: 'api.anthropic.com',
          env: { ANTHROPIC_API_KEY: 'nixie-broker-placeholder' },
          reference: 'deployment:anthropic',
          fingerprint: ctx.sandboxes.secrets[0]?.fingerprint,
        },
      ],
    },
  ]);
});

test('it grants the secret the sandbox backend holds when the secrets file has no credential for the profile', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await ctx.startRunner({
    models: buildMockModelsConfig({
      profiles: {
        'chat-direct': { baseURL: 'https://api.anthropic.com', authHeader: 'bearer' },
      },
    }),
    credential: null,
    toolNames: ['notes_read'],
  });

  expect(ctx.sandboxes.secrets).toStrictEqual([
    {
      name: 'nixie-model-5954bac4248961e3907',
      value: null,
      host: 'api.anthropic.com',
      header: 'bearer',
    },
  ]);

  expect(ctx.sandboxes.created[0]?.grants).toStrictEqual([
    {
      secret: 'nixie-model-5954bac4248961e3907',
      host: 'api.anthropic.com',
      route: 'chat-direct',
      paths: ['/v1/messages', '/v1/messages/count_tokens', '/v1/models', '/v1/models/*'],
      env: { ANTHROPIC_AUTH_TOKEN: 'nixie-broker-placeholder' },
    },
  ]);
});

test('it opens a turn with at most the batch limit of inbox records and leaves the rest for the next step', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await Promise.all(Array.from({ length: 66 }, (_, index) => ctx.writeMessage(`Note ${index}.`)));
  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  const task = await readTestTaskProgress(ctx.context, 'conversation');

  expect(ctx.sandboxes.turns.map((turn) => turn.input.length)).toStrictEqual([64, 2]);
  expect(task.state).toBe('waiting');
});

test("it tells a wait notice past a full batch in the first turn's opening, with no inbox ID", async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await Promise.all(Array.from({ length: 64 }, (_, index) => ctx.writeMessage(`Note ${index}.`)));

  const [notice] = await writeInboxRecords(ctx.context, [
    {
      kind: 'spend.wait_notice',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: waitNoticeCodec.encode({
        shortID: 'k3vq8m2xpa',
        taskID: 'conversation',
        sinceMs: 0,
        untilMs: 5 * 60_000,
      }),
    },
  ]);

  invariant(notice !== undefined, 'the notice was written');

  await ctx.runNextStep(runner);

  const first = ctx.sandboxes.turns[0]?.input[0]?.text;

  expect([ctx.sandboxes.turns[0]?.input.length, first]).toStrictEqual([
    64,
    expect.toSatisfy(
      (text: string) =>
        text.includes(
          'This task waited about 5 min for a spending limit and has resumed. Nothing was lost.',
        ) && !text.includes(`#${String(notice.sequence)}`),
    ),
  ]);
});

test('it tells a wait notice once, and takes it with no turn when it is all the next wake holds', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await Promise.all(Array.from({ length: 64 }, (_, index) => ctx.writeMessage(`Note ${index}.`)));

  await writeInboxRecords(ctx.context, [
    {
      kind: 'spend.wait_notice',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: waitNoticeCodec.encode({
        shortID: 'k3vq8m2xpa',
        taskID: 'conversation',
        sinceMs: 0,
        untilMs: 5 * 60_000,
      }),
    },
  ]);

  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  const task = await readTestTaskProgress(ctx.context, 'conversation');
  const [notice] = await ctx.readKinds('spend.wait_notice');

  invariant(notice !== undefined, 'the notice was written');

  expect([ctx.sandboxes.turns.length, task.state, task.readCursor]).toStrictEqual([
    1,
    'waiting',
    notice.sequence,
  ]);
});

test('it tells a wait notice in no later turn, while later batches still fall short of it', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await Promise.all(Array.from({ length: 128 }, (_, index) => ctx.writeMessage(`Note ${index}.`)));

  await writeInboxRecords(ctx.context, [
    {
      kind: 'spend.wait_notice',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: waitNoticeCodec.encode({
        shortID: 'k3vq8m2xpa',
        taskID: 'conversation',
        sinceMs: 0,
        untilMs: 5 * 60_000,
      }),
    },
  ]);

  await ctx.writeMessage('After the wait.');
  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  const told = ctx.sandboxes.turns.map((turn) =>
    turn.input.some((message) => message.text.includes('This task waited')),
  );

  expect(told).toStrictEqual([true, false, false]);
});

test("it tells a wait notice that sits behind more images than a turn takes in the first turn's opening", async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await writeInboxRecords(
    ctx.context,
    Array.from({ length: 26 }, () => ({
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { images: Array.from({ length: 4 }, () => ({ mediaType: 'image/png' })) },
      erasable: { text: 'Four more icons.' },
      attachments: Array.from({ length: 4 }, () => new Uint8Array(6).fill(3)),
    })),
  );

  await writeInboxRecords(ctx.context, [
    {
      kind: 'spend.wait_notice',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: waitNoticeCodec.encode({
        shortID: 'k3vq8m2xpa',
        taskID: 'conversation',
        sinceMs: 0,
        untilMs: 5 * 60_000,
      }),
    },
  ]);

  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  const told = ctx.sandboxes.turns.map((turn) => [
    turn.input.length,
    turn.input.some((message) => message.text.includes('This task waited')),
  ]);

  expect(told).toStrictEqual([
    [25, true],
    [1, false],
  ]);
});

test('it tells a wait notice again when the turn whose opening told it read none of its messages', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await Promise.all(Array.from({ length: 64 }, (_, index) => ctx.writeMessage(`Note ${index}.`)));

  await writeInboxRecords(ctx.context, [
    {
      kind: 'spend.wait_notice',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: waitNoticeCodec.encode({
        shortID: 'k3vq8m2xpa',
        taskID: 'conversation',
        sinceMs: 0,
        untilMs: 5 * 60_000,
      }),
    },
  ]);

  ctx.sandboxes.setGuestScript(async (turn, guest) => {
    const frames = await buildStubTurnScript(() => ({}))(turn, guest);

    return frames.filter((frame) => ctx.sandboxes.turns.length > 1 || frame.type !== 'read');
  });

  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  const told = ctx.sandboxes.turns.map((turn) =>
    turn.input.some((message) => message.text.includes('This task waited')),
  );

  expect(told).toStrictEqual([true, true]);
});

test('it tells a wait notice in the batch again when the turn read only the opening, though a later notice was told', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await Promise.all(Array.from({ length: 63 }, (_, index) => ctx.writeMessage(`Note ${index}.`)));

  await writeInboxRecords(
    ctx.context,
    [5, 9].map((minutes) => ({
      kind: 'spend.wait_notice',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: waitNoticeCodec.encode({
        shortID: 'k3vq8m2xpa',
        taskID: 'conversation',
        sinceMs: 0,
        untilMs: minutes * 60_000,
      }),
    })),
  );

  ctx.sandboxes.setGuestScript(async (turn, guest) => {
    const frames = await buildStubTurnScript(() => ({}))(turn, guest);

    return frames.map((frame) =>
      frame.type === 'read' && ctx.sandboxes.turns.length === 1
        ? { type: 'read' as const, uuids: frame.uuids.slice(0, 1) }
        : frame,
    );
  });

  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  const retry = ctx.sandboxes.turns[1]?.input ?? [];

  expect(retry.some((message) => message.text.includes('waited about 5 min'))).toBe(true);
});

test('it tells a wait notice once though a message before it stays unread across turns', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await Promise.all(Array.from({ length: 64 }, (_, index) => ctx.writeMessage(`Note ${index}.`)));

  await writeInboxRecords(ctx.context, [
    {
      kind: 'spend.wait_notice',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: waitNoticeCodec.encode({
        shortID: 'k3vq8m2xpa',
        taskID: 'conversation',
        sinceMs: 0,
        untilMs: 5 * 60_000,
      }),
    },
  ]);

  ctx.sandboxes.setGuestScript(async (turn, guest) => {
    const frames = await buildStubTurnScript(() => ({}))(turn, guest);

    return frames.map((frame) =>
      frame.type === 'read'
        ? {
            type: 'read' as const,
            uuids: turn.input
              .filter((message) => !message.text.includes('Note 63.'))
              .map((message) => message.uuid),
          }
        : frame,
    );
  });

  await ctx.runNextStep(runner);
  await ctx.writeMessage('After the wait.');
  await ctx.runNextStep(runner);
  await ctx.writeMessage('Later still.');
  await ctx.runNextStep(runner);

  const told = ctx.sandboxes.turns.map((turn) =>
    turn.input.some((message) => message.text.includes('This task waited')),
  );

  expect(told).toStrictEqual([true, false, false]);
});

test('it rebuilds a full session for an image that sits behind a told wait notice', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    imageBudget: { bytes: 100_000, count: 1 },
  });

  const photo = {
    kind: 'owner_message' as const,
    definitions: { snapshotHash: 'sha256:test' },
    thread: 'conversation',
    payload: { images: [{ mediaType: 'image/jpeg' }] },
    erasable: { text: 'The garden bed.' },
    attachments: [new Uint8Array(60).fill(7)],
  };

  await Promise.all(Array.from({ length: 63 }, (_, index) => ctx.writeMessage(`Note ${index}.`)));

  await writeInboxRecords(ctx.context, [
    photo,
    {
      kind: 'spend.wait_notice',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: waitNoticeCodec.encode({
        shortID: 'k3vq8m2xpa',
        taskID: 'conversation',
        sinceMs: 0,
        untilMs: 5 * 60_000,
      }),
    },
    photo,
  ]);

  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  expect(ctx.sandboxes.turns.map((turn) => turn.resume === null)).toStrictEqual([true, true]);
});

test('it runs no model turn for a wake of told wait notices alone when the summary of a full session fails', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript(buildStubTurnScript(() => ({ contextSize: 170_000 })));

  ctx.sandboxes.setSummaryScript(() => [
    { type: 'failed', reason: 'error', detail: 'the summary call ended with no summary' },
  ]);

  await Promise.all(Array.from({ length: 64 }, (_, index) => ctx.writeMessage(`Note ${index}.`)));

  await writeInboxRecords(ctx.context, [
    {
      kind: 'spend.wait_notice',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: waitNoticeCodec.encode({
        shortID: 'k3vq8m2xpa',
        taskID: 'conversation',
        sinceMs: 0,
        untilMs: 5 * 60_000,
      }),
    },
  ]);

  await ctx.runNextStep(runner);
  await ctx.runNextStep(runner);

  const task = await readTestTaskProgress(ctx.context, 'conversation');
  const [notice] = await ctx.readKinds('spend.wait_notice');

  invariant(notice !== undefined, 'the notice was written');

  expect([ctx.sandboxes.turns.length, task.readCursor]).toStrictEqual([1, notice.sequence]);
});

test('it keeps the session boundary and runs no turn for a step with nothing unread', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  const result = await runner.runStep({
    run: null,
    taskID: 'conversation',
    stepKey: 'conversation:4',
    lease: {
      kind: 'task',
      workID: 'conversation',
      holder: 'runner-1',
      generation: 1,
      epoch: 1,
      expiresAt: Date.now() + 60_000,
    },
    inbox: [],
    wake: { hop: 0, cause: { kind: 'carried' } },
    sessionBoundary: '{"sessionID":"s","messageID":"m"}',
    signal: new AbortController().signal,
    interrupt: new AbortController().signal,
  });

  expect(result).toStrictEqual({
    next: 'wait',
    records: [],
    acknowledged: [],
    sessionBoundary: '{"sessionID":"s","messageID":"m"}',
  });

  expect(ctx.sandboxes.turns).toStrictEqual([]);
});

test('it starts with a stored key that no one has added yet, and grants nothing until the key arrives', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: { backend: 'stored', name: 'work-key' },
    toolNames: ['notes_read'],
  });

  expect({ created: ctx.sandboxes.created, secrets: ctx.sandboxes.secrets }).toStrictEqual({
    created: [],
    secrets: [],
  });

  await ctx.credentials.store.writeStored('work-key', 'not-a-stored-key-1');
  await ctx.sendMessage(runner, 'Hi.');

  expect(ctx.sandboxes.secrets.map((secret) => [secret.value, secret.reference])).toStrictEqual([
    ['not-a-stored-key-1', 'stored:work-key'],
  ]);
});

test('it runs a session cleanup on a runner that holds no stored key yet', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: { backend: 'stored', name: 'work-key' },
    toolNames: ['notes_read'],
  });

  await runner.cleanupSessions({ noteID: 'k3x9m2p7qa' });

  const cleaned = await ctx.readKinds('model.session_cleanup_completed');

  expect(cleaned).toHaveLength(1);
});

test('it runs the step after a stored key is replaced on a new conversation sandbox that holds the new key', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await ctx.credentials.store.writeStored('work-key', 'not-a-stored-key-1');

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: { backend: 'stored', name: 'work-key' },
    toolNames: ['notes_read'],
  });

  await ctx.sendMessage(runner, 'Hi.');
  await ctx.credentials.store.writeStored('work-key', 'not-a-stored-key-2');
  await ctx.sendMessage(runner, 'Hi again.');

  expect({
    values: ctx.sandboxes.secrets.map((secret) => secret.value),
    grantedSecrets: ctx.sandboxes.created.map((spec) => spec.grants[0]?.secret),
    destroyed: ctx.sandboxes.destroyed.length,
  }).toStrictEqual({
    values: ['not-a-stored-key-1', 'not-a-stored-key-2'],
    grantedSecrets: ctx.sandboxes.secrets.map((secret) => secret.name),
    destroyed: 1,
  });
});

test('it keeps the conversation sandbox across restarts on one profile and replaces it on another', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const profiles = {
    'chat-direct': { baseURL: 'https://api.anthropic.com' },
    'chat-aggregator': { baseURL: 'https://gateway.example/anthropic' },
  };

  await ctx.startRunner({
    models: buildMockModelsConfig({ profiles }),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await ctx.startRunner({
    models: buildMockModelsConfig({ profiles }),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await ctx.startRunner({
    models: buildMockModelsConfig({ profiles, roles: { conversation: 'chat-aggregator' } }),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  expect(ctx.sandboxes.created.map((spec) => spec.grants[0]?.host)).toStrictEqual([
    'api.anthropic.com',
    'gateway.example',
  ]);

  expect(ctx.sandboxes.destroyed).toHaveLength(1);
});

test('it copies the session into the new conversation sandbox and then destroys the old one when the image changed', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const before = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    image: 'conversation-old',
  });

  ctx.sandboxes.setGuestScript(() => [
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
        messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      turns: 1,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  ]);

  await ctx.sendMessage(before, 'Hi.');

  const [old] = await ctx.sandboxes.adapter.list('conversation');

  invariant(old !== undefined, 'the old sandbox is live');

  await old.copyIn([
    {
      path: '/home/nixie/.claude/projects/-home-nixie-conversation/7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001.jsonl',
      content: new TextEncoder().encode('{"uuid":"old-turn"}\n'),
    },
  ]);

  const log = mock<ConversationRunnerOptions['log']>();

  await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    image: 'conversation-new',
    log,
  });

  const live = await ctx.sandboxes.adapter.list('conversation');
  const liveNow = await ctx.sandboxes.adapter.list('conversation');

  const newSandbox = liveNow.find((sandbox) => sandbox.spec.image === 'conversation-new');

  invariant(newSandbox !== undefined, 'the new sandbox is live');

  const [file] = await newSandbox.copyOut([
    '/home/nixie/.claude/projects/-home-nixie-conversation/7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001.jsonl',
  ]);

  const transcript = new TextDecoder().decode(file?.content);

  expect(ctx.sandboxes.created.map((spec) => spec.image)).toStrictEqual([
    'conversation-old',
    'conversation-new',
  ]);

  // a stub sandbox refuses file calls once destroyed, so this copy ran before the destroy
  expect(transcript).toBe('{"uuid":"old-turn"}\n');
  expect(log).not.toHaveBeenCalled();
  expect(ctx.sandboxes.destroyed).toStrictEqual([old.id]);
  expect(live.map((sandbox) => sandbox.spec.image)).toStrictEqual(['conversation-new']);
});

test('it keeps the newer transcript of the kept conversation sandbox when an older one survived a failed destroy', async () => {
  const ctx = await setupTest();

  const models = buildMockModelsConfig();

  await createConversationTask(ctx.context);

  const first = await ctx.startRunner({
    models,
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    image: 'conversation-old',
  });

  ctx.sandboxes.setGuestScript(() => [
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
        messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      turns: 1,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  ]);

  await ctx.sendMessage(first, 'Hi.');

  const [old] = await ctx.sandboxes.adapter.list('conversation');

  invariant(old !== undefined, 'the old sandbox is live');

  await old.copyIn([
    {
      path: '/home/nixie/.claude/projects/-home-nixie-conversation/7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001.jsonl',
      content: new TextEncoder().encode('{"uuid":"old-turn"}\n'),
    },
  ]);

  ctx.sandboxes.setDestroyError(new Error('the host is gone'));

  await ctx.startRunner({
    models,
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    image: 'conversation-new',
  });

  const liveKept = await ctx.sandboxes.adapter.list('conversation');

  const kept = liveKept.find((sandbox) => sandbox.spec.image === 'conversation-new');

  invariant(kept !== undefined, 'the new sandbox is live');

  await kept.copyIn([
    {
      path: '/home/nixie/.claude/projects/-home-nixie-conversation/7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001.jsonl',
      content: new TextEncoder().encode('{"uuid":"old-turn"}\n{"uuid":"later-turn"}\n'),
    },
  ]);

  await ctx.startRunner({
    models,
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    image: 'conversation-new',
  });

  const liveNow = await ctx.sandboxes.adapter.list('conversation');

  const newSandbox = liveNow.find((sandbox) => sandbox.spec.image === 'conversation-new');

  invariant(newSandbox !== undefined, 'the new sandbox is live');

  const [file] = await newSandbox.copyOut([
    '/home/nixie/.claude/projects/-home-nixie-conversation/7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001.jsonl',
  ]);

  const transcript = new TextDecoder().decode(file?.content);

  expect(transcript).toBe('{"uuid":"old-turn"}\n{"uuid":"later-turn"}\n');
});

test('it copies the session into the kept conversation sandbox when it holds no transcript and an older one survived', async () => {
  const ctx = await setupTest();

  const models = buildMockModelsConfig();

  await createConversationTask(ctx.context);

  const first = await ctx.startRunner({
    models,
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    image: 'conversation-old',
  });

  ctx.sandboxes.setGuestScript(() => [
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: '5b2e8f14-6c1d-4a7e-8f3b-2d9c0e1a4b01',
        messageID: '5b2e8f14-6c1d-4a7e-8f3b-2d9c0e1a4b02',
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      turns: 1,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  ]);

  await ctx.sendMessage(first, 'Hi.');

  const [old] = await ctx.sandboxes.adapter.list('conversation');

  invariant(old !== undefined, 'the old sandbox is live');

  ctx.sandboxes.setDestroyError(new Error('the host is gone'));

  await ctx.startRunner({
    models,
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    image: 'conversation-new',
  });

  await old.copyIn([
    {
      path: '/home/nixie/.claude/projects/-home-nixie-conversation/5b2e8f14-6c1d-4a7e-8f3b-2d9c0e1a4b01.jsonl',
      content: new TextEncoder().encode('{"uuid":"old-turn"}\n'),
    },
  ]);

  await ctx.startRunner({
    models,
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    image: 'conversation-new',
  });

  const live = await ctx.sandboxes.adapter.list('conversation');

  const kept = live.find((sandbox) => sandbox.spec.image === 'conversation-new');

  invariant(kept !== undefined, 'the new sandbox is live');

  const [file] = await kept.copyOut([
    '/home/nixie/.claude/projects/-home-nixie-conversation/5b2e8f14-6c1d-4a7e-8f3b-2d9c0e1a4b01.jsonl',
  ]);

  expect(new TextDecoder().decode(file?.content)).toBe('{"uuid":"old-turn"}\n');
});

test('it logs a failed destroy of the old conversation sandbox and still starts the runner', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    image: 'conversation-old',
  });

  ctx.sandboxes.setDestroyError(new Error('the host is gone'));

  const log = mock<ConversationRunnerOptions['log']>();

  await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    image: 'conversation-new',
    log,
  });

  expect(log).toHaveBeenCalledExactlyOnceWith(
    'sandbox.remove_failed',
    { sandboxID: expect.toBeString(), error: 'Error', message: 'the host is gone' },
    'error',
  );

  expect(ctx.sandboxes.created.map((spec) => spec.image)).toStrictEqual([
    'conversation-old',
    'conversation-new',
  ]);
});

test('it tries every replaced sandbox for the session and logs one warning that names each', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const before = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await ctx.sendMessage(before, 'Hi.');

  const existing = await ctx.sandboxes.adapter.list('conversation');

  await Promise.all(
    existing.map((sandbox) =>
      ctx.sandboxes.adapter.create({ ...sandbox.spec, image: 'conversation-stale' }),
    ),
  );

  const replaced = await ctx.sandboxes.adapter.list('conversation');

  const log = mock<ConversationRunnerOptions['log']>();

  await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef('other'),
    toolNames: ['notes_read'],
    log,
  });

  expect(log).toHaveBeenCalledExactlyOnceWith('conversation.session_copy_failed', {
    toSandboxID: expect.toBeString(),
    reason: expect.toSatisfy((reason: string) =>
      replaced.every((sandbox) => reason.includes(sandbox.id)),
    ),
  });
});

test('it puts the memory note before the first message of the turn and leaves the rest as sent', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    memory: {
      readTurnNote: () =>
        Promise.resolve({
          text: 'Memory changed: you moved to Lisbon.',
          throughSequence: 7,
          eventCount: 0,
          sources: [],
        }),
    },
  });

  await ctx.writeMessage('First.');
  await ctx.writeMessage('Second.');
  await ctx.runNextStep(runner);

  expect(ctx.sandboxes.turns[0]?.input).toStrictEqual([
    {
      uuid: '6e697869-0000-8000-8000-000000000002',
      text: expect.toSatisfy((text: string) =>
        /^<system-message type="status"[\s\S]+<\/system-message id="[\da-f]{12}">\n\nMemory changed: you moved to Lisbon\.\n\n<owner-message id="\d+" from="the owner" sent="\w{3} \d{1,2} \w{3}(?: \d{4})?, \d{2}:\d{2}, UTC">\nFirst\.\n<\/owner-message>$/u.test(
          text,
        ),
      ),
    },
    {
      uuid: '6e697869-0000-8000-8000-000000000003',
      text: expect.toSatisfy((text: string) =>
        /^<owner-message id="\d+" from="the owner" sent="\w{3} \d{1,2} \w{3}(?: \d{4})?, \d{2}:\d{2}, UTC">\nSecond\.\n<\/owner-message>$/u.test(
          text,
        ),
      ),
    },
  ]);
});

test('it records the sequence the memory note covers on the turn end', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    memory: {
      readTurnNote: () =>
        Promise.resolve({
          text: 'Memory changed: you moved to Lisbon.',
          throughSequence: 7,
          eventCount: 0,
          sources: [],
        }),
    },
  });

  await ctx.writeMessage('Hi.');
  await ctx.runNextStep(runner);

  const records = await ctx.readKinds('model.turn_ended');

  expect(records).toMatchObject([{ payload: { memoryNotedThrough: 7 } }]);
});

test('it records the sequence a turn with no memory changes covers and adds no memory note', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    memory: {
      readTurnNote: () =>
        Promise.resolve({ text: null, throughSequence: 4, eventCount: 0, sources: [] }),
    },
  });

  await ctx.writeMessage('Hi.');
  await ctx.runNextStep(runner);

  const records = await ctx.readKinds('model.turn_ended');

  expect(ctx.sandboxes.turns[0]?.input).toStrictEqual([
    {
      uuid: '6e697869-0000-8000-8000-000000000002',
      text: expect.toSatisfy((text: string) =>
        /^<system-message type="status"[\s\S]+<\/system-message id="[\da-f]{12}">\n\n<owner-message id="\d+" from="the owner" sent="\w{3} \d{1,2} \w{3}(?: \d{4})?, \d{2}:\d{2}, UTC">\nHi\.\n<\/owner-message>$/u.test(
          text,
        ),
      ),
    },
  ]);

  expect(records).toMatchObject([{ payload: { memoryNotedThrough: 4 } }]);
});

test('it ends a turn that a task report alone woke, keeps the text written before, and records the turn end as silent', async () => {
  const ctx = await setupTest();

  const messaging = {
    directory: [
      {
        taskID: 'sweeper',
        name: 'Sweeper',
        brief: 'Saves.',
        wakeable: true,
        speaker: 'plain_task' as const,
      },
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation' as const,
      },
    ],
    unlisted: [],
    hopLimit: 20,
    ownerName: 'Robin',
    agentName: null,
  };

  await createConversationTask(ctx.context);
  await createSystemTask(ctx.context, 'sweeper');
  await claimTask(ctx.context, { holder: 'runner-b', leaseMs: 60_000 });

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['turn.end_silently'],
    messaging,
  });

  const ends: (string | undefined)[] = [];

  ctx.sandboxes.setGuestScript((turn) => {
    ends.push(ctx.steps.at(-1)?.session?.endSilently?.());

    return [
      { type: 'read', uuids: turn.input.map((message) => message.uuid) },
      {
        type: 'assistant',
        messageID: crypto.randomUUID(),
        text: 'The writer saved two memories.',
        toolUses: [],
      },
      {
        type: 'ended',
        boundary: {
          harness: 'agent-sdk',
          sessionID: crypto.randomUUID(),
          messageID: crypto.randomUUID(),
        },
        outcome: 'finished',
        stopReason: 'end_turn',
        turns: 2,
        usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
      },
    ];
  });

  await writeTestTaskMessage(ctx.context, messaging, {
    from: 'sweeper',
    to: 'conversation',
    kind: 'report',
    body: 'Two memories saved.',
    replyTo: null,
    onBehalfOf: [],
    wake: true,
  });

  await ctx.runNextStep(runner);

  const replies = await ctx.readKinds('model.reply');
  const ended = await ctx.readKinds('model.turn_ended');

  expect(ends).toStrictEqual(['ended']);

  expect(replies.map((reply) => reply.erasable)).toStrictEqual([
    { status: 'readable', fields: { text: 'The writer saved two memories.' } },
  ]);

  expect(ended).toStrictEqual([
    {
      sequence: expect.any(Number),
      recordedAt: expect.any(Date),
      kind: 'model.turn_ended',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      stepKey: null,
      parent: null,
      contentSource: null,
      decision: null,
      promptCause: null,
      approval: null,
      payload: {
        model: expect.any(String),
        profile: expect.any(String),
        outcome: 'finished',
        stopReason: 'end_turn',
        turns: 2,
        inputTokens: 10,
        outputTokens: 5,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        pinnedCore: [],
        retrieved: [],
        invalidatedThrough: 0,
        sessionImageBytes: 0,
        sessionImageCount: 0,
        recalledThrough: 0,
        isSilent: true,
      },
      erasable: { status: 'none' },
    },
  ]);
});

test.each([
  { name: 'a message from you', reports: [] },
  { name: 'a task report and a message from you', reports: ['Two memories saved.'] },
])('it refuses to end a turn that holds $name silently, and records its reply', async (row) => {
  const ctx = await setupTest();

  const messaging = {
    directory: [
      {
        taskID: 'sweeper',
        name: 'Sweeper',
        brief: 'Saves.',
        wakeable: true,
        speaker: 'plain_task' as const,
      },
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation' as const,
      },
    ],
    unlisted: [],
    hopLimit: 20,
    ownerName: 'Robin',
    agentName: null,
  };

  await createConversationTask(ctx.context);
  await createSystemTask(ctx.context, 'sweeper');
  await claimTask(ctx.context, { holder: 'runner-b', leaseMs: 60_000 });

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['turn.end_silently'],
    messaging,
  });

  const ends: (string | undefined)[] = [];

  ctx.sandboxes.setGuestScript((turn, guest) => {
    ends.push(ctx.steps.at(-1)?.session?.endSilently?.());

    return buildStubTurnScript(() => ({ reply: 'Yes, Thursday works.' }))(turn, guest);
  });

  for (const body of row.reports) {
    await writeTestTaskMessage(ctx.context, messaging, {
      from: 'sweeper',
      to: 'conversation',
      kind: 'report',
      body,
      replyTo: null,
      onBehalfOf: [],
      wake: true,
    });
  }

  await ctx.writeMessage('Does Thursday work?');
  await ctx.runNextStep(runner);

  const replies = await ctx.readKinds('model.reply');
  const ended = await ctx.readKinds('model.turn_ended');

  expect(ends).toStrictEqual(['refused']);

  expect(replies).toStrictEqual([
    {
      sequence: expect.any(Number),
      recordedAt: expect.any(Date),
      kind: 'model.reply',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      stepKey: null,
      parent: null,
      contentSource: null,
      decision: null,
      promptCause: null,
      approval: null,
      payload: {
        model: expect.any(String),
        profile: expect.any(String),
        messageID: expect.any(String),
        readSequences: Array.from({ length: row.reports.length + 1 }, () => expect.any(Number)),
        runID: expect.any(String),
      },
      erasable: { status: 'readable', fields: { text: 'Yes, Thursday works.' } },
    },
  ]);

  expect(ended).toStrictEqual([
    {
      sequence: expect.any(Number),
      recordedAt: expect.any(Date),
      kind: 'model.turn_ended',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      stepKey: null,
      parent: null,
      contentSource: null,
      decision: null,
      promptCause: null,
      approval: null,
      payload: {
        model: expect.any(String),
        profile: expect.any(String),
        outcome: 'finished',
        stopReason: 'end_turn',
        turns: 1,
        inputTokens: 10,
        outputTokens: 5,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        pinnedCore: [],
        retrieved: [],
        invalidatedThrough: 0,
        sessionImageBytes: 0,
        sessionImageCount: 0,
        recalledThrough: 0,
      },
      erasable: { status: 'none' },
    },
  ]);
});

test('it passes a message from you that lands after a silent end only to the next turn', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const events: string[] = [];

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['turn.end_silently'],
    log: (event) => {
      events.push(event);
    },
  });

  const delivered: InboxMessage[] = [];

  ctx.sandboxes.setGuestScript(async (turn, guest) => {
    ctx.steps.at(-1)?.session?.endSilently?.();

    await ctx.writeMessage('Are you there?');

    await waitForCondition(() => {
      delivered.push(...takeGuestMessages(guest));

      return delivered.length > 0 || events.includes('session.live_message_held');
    });

    return [
      { type: 'read', uuids: [...turn.input, ...delivered].map((message) => message.uuid) },
      {
        type: 'ended',
        boundary: {
          harness: 'agent-sdk',
          sessionID: crypto.randomUUID(),
          messageID: crypto.randomUUID(),
        },
        outcome: 'finished',
        stopReason: 'end_turn',
        turns: 1,
        usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
      },
    ];
  });

  await writeInboxRecords(ctx.context, [
    {
      kind: 'timer.fired',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { timerID: 'tide-check', taskID: 'conversation', dueAt: 1000, firedAt: 1000 },
    },
  ]);

  await ctx.runNextStep(runner);

  ctx.sandboxes.setGuestScript(buildStubTurnScript(() => ({ reply: 'Here.' })));

  await ctx.runNextStep(runner);

  expect(delivered).toStrictEqual([]);
  expect(ctx.sandboxes.turns[1]?.input.at(-1)?.text).toInclude('Are you there?');
});

test('it records no noted sequence on the turn end of a runner with no memory note', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await ctx.writeMessage('Hi.');
  await ctx.runNextStep(runner);

  const records = await ctx.readKinds('model.turn_ended');

  expect(records).toStrictEqual([
    expect.objectContaining({
      payload: expect.toSatisfy((payload: object) => !('memoryNotedThrough' in payload)),
    }),
  ]);
});

test("it renders a restore notice in the turn that the owner's next message wakes, as one system message", async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript(buildStubTurnScript(() => ({ reply: 'Noted.' })));

  await writeInboxRecords(ctx.context, [
    {
      kind: 'recovery.notice',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: { recoveryID: 'recovery-a', restoredAt: 2000, backupTakenAt: 1000 },
    },
  ]);

  await ctx.writeMessage('Are you back?');
  await ctx.runNextStep(runner);

  const text = ctx.sandboxes.turns[0]?.input.map((message) => message.text).join('\n') ?? '';

  expect(text).toMatch(/<system-message type="restore" [^>]*>\n\[#\d+\] nixie was restored at /u);
  expect(text).toInclude('The log holds nothing after that time.');
  expect(text).toInclude('Are you back?');
});

test('it writes each reply to the thread as the host reads it, before the turn ends', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  const seen = { replies: 0, turnEnds: -1 };

  ctx.sandboxes.setGuestScript(async (turn, guest) => {
    invariant(guest.emit);

    guest.emit([{ type: 'assistant', messageID: 'msg_1', text: 'Let me check.', toolUses: [] }]);

    await waitForCondition(async () => {
      const replies = await ctx.readKinds('model.reply');

      return replies.length === 1;
    });

    const replies = await ctx.readKinds('model.reply');
    const ends = await ctx.readKinds('model.turn_ended');

    seen.replies = replies.length;
    seen.turnEnds = ends.length;

    return [
      { type: 'read', uuids: turn.input.map((message) => message.uuid) },
      {
        type: 'ended',
        boundary: {
          harness: 'agent-sdk',
          sessionID: crypto.randomUUID(),
          messageID: crypto.randomUUID(),
        },
        outcome: 'finished',
        stopReason: 'end_turn',
        turns: 1,
        usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
      },
    ];
  });

  await ctx.sendMessage(runner, 'What is on today?');

  const voids = await ctx.readKinds('model.reply_voided');

  expect({ seen, voids }).toStrictEqual({ seen: { replies: 1, turnEnds: 0 }, voids: [] });
});

test('it writes no reply and ends the turn when the runner lost its lease', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  ctx.sandboxes.setGuestScript((turn) => {
    ctx.clock.advance(120_000);

    return [
      { type: 'read', uuids: turn.input.map((message) => message.uuid) },
      { type: 'assistant', messageID: 'msg_1', text: 'Too late.', toolUses: [] },
    ];
  });

  await ctx.sendMessage(runner, 'What is on today?');

  const [replies, voids] = await Promise.all([
    ctx.readKinds('model.reply'),
    ctx.readKinds('model.reply_voided'),
  ]);

  expect({ replies, voids }).toStrictEqual({ replies: [], voids: [] });
});

test('it commits a turn whose owner message cut a reply, with no failed step, all 3 burst messages acknowledged, and the cut count on the turn end', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  const live = { last: 0 };

  const script = buildStubLiveTurnScript(
    async () => {
      await ctx.writeMessage('Burst one.');
      await ctx.writeMessage('Burst two.');

      const [last] = await ctx.writeMessage('Burst three.');

      live.last = last?.sequence ?? 0;
    },
    { messages: 3 },
  );

  ctx.sandboxes.setGuestScript(script.script);

  await ctx.writeMessage('Explain how a clock works.');
  await ctx.runNextStep(runner);

  const task = await readTestTaskProgress(ctx.context, 'conversation');
  const [ended] = await ctx.readKinds('model.turn_ended');
  const voids = await ctx.readKinds('model.reply_voided');

  expect(script.cutting).toHaveLength(3);
  expect(task).toMatchObject({ state: 'waiting', stepErrors: 0, readCursor: live.last });
  expect(ended?.payload).toMatchObject({ outcome: 'finished', cutCalls: 1 });
  expect(voids).toStrictEqual([]);
});

test('it does not cut a reply for a task message', async () => {
  const ctx = await setupTest();

  const messaging = {
    directory: [
      {
        taskID: 'sweeper',
        name: 'Sweeper',
        brief: 'Saves.',
        wakeable: true,
        speaker: 'plain_task' as const,
      },
      {
        taskID: 'conversation',
        name: 'Conversation',
        brief: 'Talks.',
        wakeable: true,
        speaker: 'conversation' as const,
      },
    ],
    unlisted: [],
    hopLimit: 20,
    ownerName: 'Robin',
    agentName: null,
  };

  await createConversationTask(ctx.context);

  await ctx.seed.systemTaskAtHop({ taskID: 'sweeper', hop: 3 });

  await claimTask(ctx.context, { holder: 'runner-b', leaseMs: 60_000 });

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['task.message'],
    messaging,
  });

  const script = buildStubLiveTurnScript(() =>
    writeTestTaskMessage(ctx.context, messaging, {
      from: 'sweeper',
      to: 'conversation',
      kind: 'question',
      body: 'Keep the note about the bike?',
      replyTo: null,
      onBehalfOf: [],
      wake: true,
    }),
  );

  ctx.sandboxes.setGuestScript(script.script);

  await ctx.sendMessage(runner, 'Anything new?');

  const [ended] = await ctx.readKinds('model.turn_ended');

  expect(script.received).toHaveLength(1);
  expect(script.cutting).toStrictEqual([]);
  expect(ended?.payload).not.toHaveProperty('cutCalls');
});

test('it counts the sources of the events block in the policy frame of the turn that reads it', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    memory: {
      readTurnNote: () =>
        Promise.resolve({
          text: 'Events.',
          throughSequence: 4,
          eventCount: 1,
          sources: ['outside'],
        }),
    },
  });

  await ctx.sendMessage(runner, 'Hi.');

  expect(ctx.steps.map((step) => step.session?.policy?.sources)).toStrictEqual([['outside']]);
});

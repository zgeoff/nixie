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
import { modelSessionSummarizedCodec, resolveRoleProfile } from '@heynixie/models';
import {
  buildMockModelsConfig,
  buildStubModelMeter,
  seedTranscriptRecords,
} from '@heynixie/models/test-utils';
import { buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { inboxKinds, waitNoticeCodec, writeInboxRecords } from '@heynixie/tasks/inbox';
import { createConversationTask } from '@heynixie/tasks/task';
import { readTestTaskProgress } from '@heynixie/tasks/test-utils';
import { waitForCondition } from '@heynixie/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { renderSpendWaitNotice } from '../inbox/render-spend-wait-notice';
import { startLoopGuest } from '../loop/start-loop-guest';
import { buildSeeder } from '../test-utils/build-seeder';
import { buildStubToolEndpoint } from '../test-utils/build-stub-tool-endpoint';
import { readRecordsByKind } from '../test-utils/read-records-by-kind';
import { runNextStep } from '../test-utils/run-next-step';
import { startTestTasks } from '../test-utils/start-test-tasks';
import type { ConversationMemory, SessionIndex } from '../types';
import type { ConversationRunnerOptions } from './start-conversation-runner';
import { startConversationRunner } from './start-conversation-runner';

interface RunnerConfig {
  readonly models: ReturnType<typeof buildMockModelsConfig>;
  readonly credential: FileCredentialRef | StoredCredentialRef | null;
  readonly toolNames: readonly string[];
  readonly memory?: Pick<ConversationRunnerOptions, 'readTurnNote' | 'readSkillCatalog'>;

  readonly index?: SessionIndex;
  readonly image?: string;
  readonly log?: ConversationRunnerOptions['log'];
  readonly clearFetchPauses?: ConversationRunnerOptions['clearFetchPauses'];

  readonly getDefinitions?: ConversationRunnerOptions['getDefinitions'];
  readonly messaging?: ConversationRunnerOptions['messaging'];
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
      render: (record, context) => renderSpendWaitNotice(record, context.at, context.timeZone),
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
        loop: { startGuest: startLoopGuest, unansweredLimit: 3, expireAfterMs: 86_400_000 },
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
        command: { argv: ['bun', '/opt/nixie/loop/src/main.ts'], env: {} },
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

  const opened = await ctx.readKinds('model.transcript_opened');
  const recalled = await ctx.readKinds('memory.recalled');

  const [turn] = ctx.sandboxes.turns;
  const text = turn?.input.map((message) => message.text).join('\n') ?? '';

  expect(
    [...text.matchAll(/<system-message type="(?<type>[a-z-]+)"/gu)].map(
      (match) => match.groups?.['type'],
    ),
  ).toStrictEqual(['status', 'pinned-memory', 'memory-index']);

  expect(text).not.toInclude('Memory index');
  expect(text).toInclude('home (1)  [b7kq2m9xza] spare pump');
  expect(opened).toMatchObject([{ payload: { reason: 'first' } }]);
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

  const opened = await ctx.readKinds('model.transcript_opened');

  const [turn] = ctx.sandboxes.turns;
  const text = turn?.input.map((message) => message.text).join('\n') ?? '';

  expect(text).not.toInclude('memory-index');
  expect(text).not.toInclude('Memory index');
  expect(opened).toMatchObject([{ payload: { reason: 'first' } }]);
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
    expect.objectContaining({ cacheLifetime: 'long' }),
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

  expect(ctx.steps).toMatchObject([
    {
      stepRunID: 'conversation:1@1',
      session: {
        key: expect.toBeString(),
        invalidatedThrough: 0,
      },
      token: 'step-token-1',
      isStopped: true,
    },
    {
      stepRunID: 'conversation:2@2',
      session: {
        key: expect.toBeString(),
        invalidatedThrough: 0,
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

  const opened = await ctx.readKinds('model.transcript_opened');

  const keys: unknown[] = opened.map((record) => `opening-${String(record.sequence)}`);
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

test('it holds the claimed step when a forget finishes before the turn starts', async () => {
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

  expect(kinds).toHaveLength(0);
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
    input: [
      {
        text: expect.toSatisfy((text: string) =>
          /^<owner-message id="\d+" from="the owner" sent="\w{3} \d{1,2} \w{3}(?: \d{4})?, \d{2}:\d{2}, UTC" since-your-last-turn="[^"]+" since-owner-last-wrote="[^"]+">\nHi again\.\n<\/owner-message>$/u.test(
            text,
          ),
        ),
      },
    ],
  });
});

test('it puts the skill catalog of the conversation in the system prompt after the persona', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const readSkillCatalog = mock(() =>
    Promise.resolve('<skills>\n- tide-tables: Reads a tide table.\n</skills>'),
  );

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
    memory: { readSkillCatalog },
  });

  await ctx.sendMessage(runner, 'When is high water?');

  expect(readSkillCatalog).toHaveBeenCalledTimes(1);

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
    { systemPrompt: expect.toInclude('You are Wren, a calm helper.') },
    { systemPrompt: expect.toInclude('You are Wren, a cheerful helper.') },
  ]);

  const opened = await ctx.readKinds('model.transcript_opened');

  expect(opened).toMatchObject([
    { payload: { reason: 'first' } },
    { payload: { reason: 'definitions' } },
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

  const opened = await ctx.readKinds('model.transcript_opened');

  expect(ctx.sandboxes.turns.map((turn) => turn.input)).toStrictEqual([
    [
      {
        text: expect.toSatisfy((text: string) =>
          /^<system-message type="status" id="(?<statusID>[\da-f]{12})" at="[^"]+">\n- Start: a new session\. Earlier history is in the event log\.\n- Session started: [^\n]+\n- Model: [^\n]+\n- “I have company” is off\.\n<\/system-message id="\k<statusID>">\n\n<system-message type="pinned-memory" id="(?<pinnedID>[\da-f]{12})" at="[^"]+">\nNothing is pinned in your memory\.\n<\/system-message id="\k<pinnedID>">\n\n<owner-message id="\d+" from="the owner" sent="\w{3} \d{1,2} \w{3}(?: \d{4})?, \d{2}:\d{2}, UTC">\nHi\.\n<\/owner-message>$/u.test(
            text,
          ),
        ),
      },
    ],
  ]);

  expect(opened).toMatchObject([{ payload: { reason: 'first', summary: null } }]);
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
      text: expect.toSatisfy(
        (text: string) =>
          text.startsWith('<system-message type="status"') &&
          text.includes('- Your context was rebuilt after a forget.') &&
          text.includes('<system-message type="recent-turns"') &&
          /\n\n<owner-message id="\d+" from="the owner" sent="\w{3} \d{1,2} \w{3}(?: \d{4})?, \d{2}:\d{2}, UTC" since-your-last-turn="[^"]+" since-owner-last-wrote="[^"]+">\nHi again\.\n<\/owner-message>$/u.test(
            text,
          ),
      ),
    },
  ]);

  expect(resumed).toMatchObject({
    input: [
      {
        text: expect.toSatisfy((text: string) =>
          /^<owner-message id="\d+" from="the owner" sent="\w{3} \d{1,2} \w{3}(?: \d{4})?, \d{2}:\d{2}, UTC" since-your-last-turn="[^"]+" since-owner-last-wrote="[^"]+">\nAnd again\.\n<\/owner-message>$/u.test(
            text,
          ),
        ),
      },
    ],
  });
});

test('it keeps the keys of the transcript records on a forget whose invalidation fails to write', async () => {
  const ctx = await setupTest();

  await createConversationTask(ctx.context);

  const runner = await ctx.startRunner({
    models: buildMockModelsConfig(),
    credential: buildMockCredentialRef(),
    toolNames: ['notes_read'],
  });

  await seedTranscriptRecords(ctx.context, 'conversation');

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
        text.includes('You were held from 00:00 to 00:05 (5 min).') &&
        !text.includes(`#${String(notice.sequence)}`),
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
    turn.input.some((message) => message.text.includes('You were held')),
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
    turn.input.filter((message) => message.text.includes('Four more icons.')).length,
    turn.input.some((message) => message.text.includes('You were held')),
  ]);

  expect(told).toStrictEqual([
    [25, true],
    [1, false],
  ]);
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
    startSequence: 1,
    holdEndingsWhen: () => {},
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
    sessionBoundary: '{"harness":"loop"}',
    signal: new AbortController().signal,
    interrupt: new AbortController().signal,
  });

  expect(result).toStrictEqual({
    next: 'wait',
    records: [],
    acknowledged: [],
    sessionBoundary: '{"harness":"loop"}',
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
      text: expect.toSatisfy((text: string) =>
        /^<system-message type="status"[\s\S]+<\/system-message id="[\da-f]{12}">\n\nMemory changed: you moved to Lisbon\.\n\n<owner-message id="\d+" from="the owner" sent="\w{3} \d{1,2} \w{3}(?: \d{4})?, \d{2}:\d{2}, UTC">\nFirst\.\n<\/owner-message>$/u.test(
          text,
        ),
      ),
    },
    {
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
      text: expect.toSatisfy((text: string) =>
        /^<system-message type="status"[\s\S]+<\/system-message id="[\da-f]{12}">\n\n<owner-message id="\d+" from="the owner" sent="\w{3} \d{1,2} \w{3}(?: \d{4})?, \d{2}:\d{2}, UTC">\nHi\.\n<\/owner-message>$/u.test(
          text,
        ),
      ),
    },
  ]);

  expect(records).toMatchObject([{ payload: { memoryNotedThrough: 4 } }]);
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

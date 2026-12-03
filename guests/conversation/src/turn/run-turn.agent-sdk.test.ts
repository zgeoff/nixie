import { expect, onTestFinished, test } from 'bun:test';
import { appendFile, mkdtemp, readdir, readlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { query } from '@anthropic-ai/claude-agent-sdk';
import type { GuestFrame, SessionPoint } from '@heynixie/wire/guest';
import { buildMockTurnFrame } from '@heynixie/wire/test-utils';
import invariant from 'tiny-invariant';
import { buildQueryRecorder } from '../test-utils/build-query-recorder';
import { createStubToolServer } from '../test-utils/create-stub-tool-server';
import { makeFailedQuery } from '../test-utils/make-failed-query';
import { startStubChangingToolServer } from '../test-utils/start-stub-changing-tool-server';
import { startStubDeferringToolServer } from '../test-utils/start-stub-deferring-tool-server';
import { startStubModel } from '../test-utils/start-stub-model';
import type { LiveMessage } from '../types';
import { runTurn } from './run-turn';

async function setupTest() {
  const home = await mkdtemp(join(tmpdir(), 'nixie-conversation-'));

  onTestFinished(() => rm(home, { recursive: true, force: true }));

  const model = startStubModel();

  onTestFinished(() => model.stop());

  const frames: GuestFrame[] = [];
  const tools = createStubToolServer();
  const recorder = buildQueryRecorder();

  return {
    home,
    model,
    tools,
    frames,
    recorder,

    channel: new TransformStream<LiveMessage, LiveMessage>(),
    deps: {
      env: { HOME: home, PATH: process.env['PATH'] ?? '', ANTHROPIC_API_KEY: 'imp-placeholder' },
      toolServer: tools.config,
      messages: [],
      emit: (frame: GuestFrame) => {
        frames.push(frame);

        return Promise.resolve();
      },
      runQuery: recorder.runQuery,

      waitBeforeReconnect: () => Promise.resolve(),
    },
  };
}

test('it gives every query() nixie tools alone, no settings, skills or SDK memory, and no CLI compaction', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies(
    { toolUse: { name: 'mcp__nixie__note_read', input: { name: 'groceries' } } },
    { text: 'You need milk.' },
  );

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url, cacheTTL: '1h' },
      systemPrompt: 'You are nixie.',
    }),
    ctx.deps,
  );

  expect(ctx.recorder.options).toStrictEqual([
    {
      tools: ['ToolSearch'],
      allowedTools: ['mcp__nixie'],
      includePartialMessages: true,
      thinking: { type: 'adaptive', display: 'summarized' },
      permissionMode: 'dontAsk',
      settingSources: [],
      strictMcpConfig: true,
      skills: [],
      verbatimPrompts: true,
      settings: {
        disableBundledSkills: true,
        autoMemoryEnabled: false,
        autoDreamEnabled: false,
        autoCompactEnabled: false,
        precomputeCompactionEnabled: false,
        idleCompaction: false,
        promptCacheTtl: '1h',
      },
      mcpServers: { nixie: ctx.tools.config },
      systemPrompt: { type: 'custom', prompt: 'You are nixie.', snapshot: false },
      cwd: join(ctx.home, 'conversation'),
      env: expect.toBeObject(),
    },
  ]);
});

test('it gives every query() the profile base URL, model and effort in its env', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({ text: 'Hello.' });

  await runTurn(
    buildMockTurnFrame({
      profile: { model: 'model-a', baseURL: ctx.model.url, effort: 'low', authHeader: 'x-api-key' },
    }),
    ctx.deps,
  );

  expect(ctx.recorder.options.map((options) => options.env)).toStrictEqual([
    {
      PATH: process.env['PATH'] ?? '',
      HOME: ctx.home,
      CLAUDE_CONFIG_DIR: join(ctx.home, '.claude'),
      ANTHROPIC_API_KEY: 'imp-placeholder',
      ANTHROPIC_BASE_URL: ctx.model.url,
      ANTHROPIC_MODEL: 'model-a',
      ANTHROPIC_SMALL_FAST_MODEL: 'model-a',
      ANTHROPIC_DEFAULT_HAIKU_MODEL: 'model-a',
      CLAUDE_CODE_EFFORT_LEVEL: 'low',
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
      DISABLE_COMPACT: '1',
      DISABLE_AUTOUPDATER: '1',
      MAX_MCP_OUTPUT_TOKENS: '12000',
      ENABLE_MCP_LARGE_OUTPUT_FILES: '0',
    },
  ]);
});

test('it offers the model nixie tools alone, with no tool search when the server defers none, on the profile model and with the placeholder credential', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({ text: 'Hello.' });

  await runTurn(
    buildMockTurnFrame({
      profile: { model: 'model-a', baseURL: ctx.model.url, authHeader: 'x-api-key' },
    }),
    ctx.deps,
  );

  expect(ctx.model.requests.filter((request) => request.path === '/v1/messages')).toMatchObject([
    {
      headers: { 'x-api-key': 'imp-placeholder' },
      body: {
        model: 'model-a',

        tools: [{ name: 'mcp__nixie__note_read' }, { name: 'mcp__nixie__note_wait' }],
      },
    },
  ]);
});

test('it sends a message of /clear to the model as text, never as a CLI command', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({ text: 'Nothing to clear here.' });

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: '/clear' }],
    }),
    ctx.deps,
  );

  const request = ctx.model.requests.findLast((candidate) => candidate.path === '/v1/messages');

  expect(request?.body?.messages).toPartiallyContain({ role: 'user', content: '/clear' });
});

test('it stops the turn with no model output when nixie tool server stays unreachable', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({ text: 'The note says to buy milk.' });

  await runTurn(buildMockTurnFrame({ profile: { baseURL: ctx.model.url } }), {
    ...ctx.deps,

    toolServer: { type: 'http', url: 'http://127.0.0.1:9/mcp', alwaysLoad: true },
  });

  expect(ctx.frames).toStrictEqual([
    {
      type: 'failed',
      reason: 'tools_not_connected',
      detail: expect.toStartWith("nixie's tool server is failed: ECONNREFUSED"),
    },
  ]);

  expect(ctx.model.requests).toStrictEqual([]);
});

test('it returns from a turn that ends at a result once the CLI process has exited', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({ text: 'You need milk.' });

  await runTurn(buildMockTurnFrame({ profile: { baseURL: ctx.model.url } }), ctx.deps);

  const pids = await readdir('/proc');

  const workDirs = await Promise.all(
    pids.map((pid) => readlink(join('/proc', pid, 'cwd')).catch(() => null)),
  );

  expect(workDirs).not.toContain(join(ctx.home, 'conversation'));
});

test('it returns from a turn that stops early once the CLI process has exited', async () => {
  const ctx = await setupTest();

  await runTurn(buildMockTurnFrame({ profile: { baseURL: ctx.model.url } }), {
    ...ctx.deps,

    toolServer: { type: 'http', url: 'http://127.0.0.1:9/mcp', alwaysLoad: true },
  });

  const pids = await readdir('/proc');

  const workDirs = await Promise.all(
    pids.map((pid) => readlink(join('/proc', pid, 'cwd')).catch(() => null)),
  );

  expect(workDirs).not.toContain(join(ctx.home, 'conversation'));
});

test('it reports each inbox message the model read, then the turn end at the last chain entry', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies(
    { toolUse: { name: 'mcp__nixie__note_read', input: { name: 'groceries' } } },
    { text: 'You need milk.' },
  );

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'What do I need?' }],
    }),
    ctx.deps,
  );

  const reply = ctx.frames.at(3);

  if (reply?.type !== 'assistant') {
    throw new Error('the fourth frame is not an assistant frame');
  }

  expect(ctx.frames).toStrictEqual([
    { type: 'read', uuids: ['6e697869-0000-8000-8000-000000000001'] },
    {
      type: 'assistant',
      messageID: expect.toBeString(),
      text: '',
      toolUses: [{ id: expect.toBeString(), name: 'mcp__nixie__note_read' }],
    },
    {
      type: 'call',
      usage: {
        uncachedInputTokens: 10,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 5,
      },
    },
    { type: 'assistant', messageID: expect.toBeString(), text: 'You need milk.', toolUses: [] },
    {
      type: 'call',
      usage: {
        uncachedInputTokens: 10,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 5,
      },
    },
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: expect.toBeString(),
        messageID: reply.messageID,
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      isError: false,
      terminalReason: 'completed',
      turns: 2,
      usage: { inputTokens: 20, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0 },
      context: { size: 10, window: 200_000 },
    },
  ]);
});

test('it reports the context of the last model call and the profile cap at the turn end', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies(
    {
      toolUse: { name: 'mcp__nixie__note_read', input: { name: 'groceries' } },
      inputTokens: 200,
      cacheReadTokens: 30_000,
      cacheWriteTokens: 4000,
    },
    { text: 'You need milk.', inputTokens: 300, cacheReadTokens: 38_000, cacheWriteTokens: 2700 },
  );

  await runTurn(
    buildMockTurnFrame({ profile: { baseURL: ctx.model.url, contextTokens: 400_000 } }),
    ctx.deps,
  );

  expect(ctx.frames.at(-1)).toMatchObject({
    type: 'ended',
    usage: { inputTokens: 500, cacheReadTokens: 68_000, cacheWriteTokens: 6700 },
    context: { size: 41_000, window: 400_000 },
  });
});

test('it reports the context size from the usage a call ends with when the stream opens with zero', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({
    text: 'You need milk.',
    isUsageDeferred: true,
    inputTokens: 300,
    cacheReadTokens: 38_000,
    cacheWriteTokens: 2700,
  });

  await runTurn(
    buildMockTurnFrame({ profile: { baseURL: ctx.model.url, contextTokens: 400_000 } }),
    ctx.deps,
  );

  expect(ctx.frames).toStrictEqual([
    { type: 'read', uuids: [expect.toBeString()] },
    {
      type: 'assistant',
      messageID: expect.toBeString(),
      text: 'You need milk.',
      toolUses: [],
    },
    {
      type: 'call',
      usage: {
        uncachedInputTokens: 300,
        cacheReadTokens: 38_000,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 2700,
        outputTokens: 5,
      },
    },
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: expect.toBeString(),
        messageID: expect.toBeString(),
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      isError: false,
      terminalReason: 'completed',
      turns: 1,
      usage: { inputTokens: 300, outputTokens: 5, cacheReadTokens: 38_000, cacheWriteTokens: 2700 },
      context: { size: 41_000, window: 400_000 },
    },
  ]);
});

test('it carries the reasoning summary on the thinking frame, the thinking tokens on the turn end, and no signature on any frame', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({
    text: 'The 09:25 ferry reaches the north pier by 08:55.',
    thinking: {
      summary: 'I list the ferries, then take the earliest that reaches the pier by 08:55.',
      signature: 'c2lnbmF0dXJlLWJsb2I=',
      thinkingTokens: 236,
    },
  });

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'Which ferry?' }],
    }),
    ctx.deps,
  );

  const reply = ctx.frames.at(2);

  if (reply?.type !== 'assistant') {
    throw new Error('the third frame is not an assistant frame');
  }

  expect(ctx.frames).toStrictEqual([
    { type: 'read', uuids: ['6e697869-0000-8000-8000-000000000001'] },
    {
      type: 'assistant',
      messageID: expect.toBeString(),
      text: '',
      toolUses: [],
      summary: 'I list the ferries, then take the earliest that reaches the pier by 08:55.',
    },
    {
      type: 'assistant',
      messageID: expect.toBeString(),
      text: 'The 09:25 ferry reaches the north pier by 08:55.',
      toolUses: [],
    },
    {
      type: 'call',
      usage: {
        uncachedInputTokens: 10,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 5,
      },
    },
    {
      type: 'ended',
      boundary: {
        harness: 'agent-sdk',
        sessionID: expect.toBeString(),
        messageID: reply.messageID,
      },
      outcome: 'finished',
      stopReason: 'end_turn',
      isError: false,
      terminalReason: 'completed',
      turns: 1,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
      thinkingTokens: 236,
      context: { size: 10, window: 200_000 },
    },
  ]);

  expect(JSON.stringify(ctx.frames)).not.toInclude('c2lnbmF0dXJlLWJsb2I');
});

test('it keeps a tool-call turn working under the summarized display, with a summary on each reply that thought', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies(
    {
      toolUse: { name: 'mcp__nixie__note_read', input: { name: 'groceries' } },
      thinking: { summary: 'I read the groceries note.', signature: 'c2ln', thinkingTokens: 12 },
    },
    {
      text: 'You need milk.',
      thinking: { summary: 'The note lists milk.', signature: 'c2ln', thinkingTokens: 34 },
    },
  );

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'What do I need?' }],
    }),
    ctx.deps,
  );

  const assistants = ctx.frames.filter((frame) => frame.type === 'assistant');

  expect(assistants).toStrictEqual([
    {
      type: 'assistant',
      messageID: expect.toBeString(),
      text: '',
      toolUses: [],
      summary: 'I read the groceries note.',
    },
    {
      type: 'assistant',
      messageID: expect.toBeString(),
      text: '',
      toolUses: [{ id: expect.toBeString(), name: 'mcp__nixie__note_read' }],
    },
    {
      type: 'assistant',
      messageID: expect.toBeString(),
      text: '',
      toolUses: [],
      summary: 'The note lists milk.',
    },
    { type: 'assistant', messageID: expect.toBeString(), text: 'You need milk.', toolUses: [] },
  ]);

  const ended = ctx.frames.at(-1);

  if (ended?.type !== 'ended') {
    throw new Error('the turn did not end');
  }

  expect(ended.outcome).toBe('finished');
  expect(ended.thinkingTokens).toBe(46);
});

test('it keeps a resumed session working under the summarized display', async () => {
  const ctx = await setupTest();

  const runTurnAt = async (text: string, resume: SessionPoint | null | undefined) => {
    await runTurn(
      buildMockTurnFrame({
        profile: { baseURL: ctx.model.url },
        resume,
        input: [{ uuid: crypto.randomUUID(), text }],
      }),
      { ...ctx.deps, toolServer: createStubToolServer().config },
    );

    const last = ctx.frames.at(-1);

    if (last?.type !== 'ended') {
      throw new Error('the turn did not end');
    }

    invariant(last.boundary);

    return last.boundary;
  };

  ctx.model.addReplies(
    { text: 'APPLE', thinking: { summary: 'I greet.', signature: 'c2ln', thinkingTokens: 5 } },
    {
      text: 'BANANA',
      thinking: { summary: 'I recall the apple.', signature: 'c2ln', thinkingTokens: 7 },
    },
  );

  const first = await runTurnAt('one', null);
  const rerun = await runTurnAt('two', first);

  const summaries = ctx.frames.flatMap((frame) =>
    frame.type === 'assistant' && frame.summary !== undefined ? [frame.summary] : [],
  );

  const messages = JSON.stringify(ctx.model.requests.at(-1)?.body?.messages);

  expect(summaries).toStrictEqual(['I greet.', 'I recall the apple.']);
  expect(messages).toInclude('APPLE');
  expect(rerun.sessionID).not.toBe(first.sessionID);
});

test('it fails the turn with no assistant frame when the model API refuses the request', async () => {
  const ctx = await setupTest();

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'What do I need?' }],
    }),
    ctx.deps,
  );

  expect(ctx.frames).toStrictEqual([
    {
      type: 'failed',
      reason: 'model_api',
      error: 'unknown',
      detail: 'API Error: 400 the stub model has no reply left',
    },
  ]);
});

test('it fails the turn with no assistant frame when the model API refuses the credential', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({ authFailure: 'invalid x-api-key' });

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'What do I need?' }],
    }),
    ctx.deps,
  );

  expect(ctx.frames).toStrictEqual([
    { type: 'failed', reason: 'model_auth', detail: 'Invalid API key · Fix external API key' },
  ]);
});

test('it fails the turn with no assistant frame when the model API refuses an OAuth credential for its organization', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({
    authFailure: 'OAuth authentication is currently not allowed for this organization.',
  });

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'What do I need?' }],
    }),
    ctx.deps,
  );

  expect(ctx.frames).toStrictEqual([
    {
      type: 'failed',
      reason: 'model_auth',
      detail:
        'Your organization has disabled Claude subscription access for Claude Code · Use an Anthropic API key instead, or ask your admin to enable access',
    },
  ]);
});

test('it fails the turn with no assistant frame when the model API refuses the call with a wait too long to retry', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({
    apiError: {
      status: 429,
      type: 'rate_limit_error',
      message: 'Weekly allowance used up',
      retryAfterSeconds: 3600,
    },
  });

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'What do I need?' }],
    }),
    ctx.deps,
  );

  expect(ctx.frames).toStrictEqual([
    {
      type: 'failed',
      reason: 'model_api',
      error: 'quota',
      detail: 'API Error: Request rejected (429) · Weekly allowance used up',
    },
  ]);
});

test('it fails the turn as a rate limit when the CLI retried the refused call before it gave up', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies(
    {
      apiError: {
        status: 429,
        type: 'rate_limit_error',
        message: 'Too many requests this minute',
        retryAfterSeconds: 1,
      },
    },
    {
      apiError: {
        status: 429,
        type: 'rate_limit_error',
        message: 'Too many requests this minute',
        shouldRetry: false,
      },
    },
  );

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'What do I need?' }],
    }),
    ctx.deps,
  );

  expect(ctx.frames).toStrictEqual([
    {
      type: 'failed',
      reason: 'model_api',
      error: 'rate_limit',
      detail: 'API Error: Request rejected (429) · Too many requests this minute',
    },
  ]);
});

test.each([
  [529, 'overloaded_error', 'Overloaded'],
  [500, 'api_error', 'Internal server error'],
])(
  'it fails the turn with no assistant frame when the model API answers %d',
  async (status, type, message) => {
    const ctx = await setupTest();

    ctx.model.addReplies({ apiError: { status, type, message, shouldRetry: false } });

    await runTurn(
      buildMockTurnFrame({
        profile: { baseURL: ctx.model.url },
        input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'What do I need?' }],
      }),
      ctx.deps,
    );

    expect(ctx.frames).toStrictEqual([
      {
        type: 'failed',
        reason: 'model_api',
        error: 'server_error',
        detail: expect.toStartWith(`API Error: ${status} ${message}.`),
      },
    ]);
  },
);

test('it fails the turn on a credit balance the model API refuses as a billing error', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({
    apiError: {
      status: 400,
      type: 'invalid_request_error',
      message: 'Your credit balance is too low to access the Anthropic API.',
    },
  });

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'What do I need?' }],
    }),
    ctx.deps,
  );

  expect(ctx.frames).toStrictEqual([
    {
      type: 'failed',
      reason: 'model_api',
      error: 'billing',
      detail: 'Credit balance is too low',
    },
  ]);
});

test('it flags the error text of an invalid request as an error reply', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({
    apiError: {
      status: 400,
      type: 'invalid_request_error',
      message: 'messages.0: text content blocks must be non-empty',
      shouldRetry: false,
    },
  });

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'What do I need?' }],
    }),
    ctx.deps,
  );

  expect(ctx.frames).toPartiallyContain(
    expect.objectContaining({ type: 'assistant', isError: true }),
  );
});

test('it reports the replies before a refused call, then fails the turn with no turn end', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies(
    { toolUse: { name: 'mcp__nixie__note_read', input: { name: 'groceries' } } },
    {
      apiError: {
        status: 429,
        type: 'rate_limit_error',
        message: 'Weekly allowance used up',
        retryAfterSeconds: 3600,
      },
    },
  );

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'What do I need?' }],
    }),
    ctx.deps,
  );

  expect(ctx.frames).toStrictEqual([
    { type: 'read', uuids: ['6e697869-0000-8000-8000-000000000001'] },
    {
      type: 'assistant',
      messageID: expect.toBeString(),
      text: '',
      toolUses: [{ id: expect.toBeString(), name: 'mcp__nixie__note_read' }],
    },
    {
      type: 'call',
      usage: {
        uncachedInputTokens: 10,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 5,
      },
    },
    {
      type: 'failed',
      reason: 'model_api',
      error: 'quota',
      detail: 'API Error: Request rejected (429) · Weekly allowance used up',
    },
  ]);
});

test('it sends the model no error text on the turn that resumes before a refused call', async () => {
  const ctx = await setupTest();

  const runTurnAt = (text: string, resume: SessionPoint | null | undefined) =>
    runTurn(
      buildMockTurnFrame({
        profile: { baseURL: ctx.model.url },
        resume,
        input: [{ uuid: crypto.randomUUID(), text }],
      }),
      { ...ctx.deps, toolServer: createStubToolServer().config },
    );

  ctx.model.addReplies(
    { text: 'Hello.' },
    {
      apiError: {
        status: 429,
        type: 'rate_limit_error',
        message: 'Weekly allowance used up',
        retryAfterSeconds: 3600,
      },
    },
    { text: 'You need milk.' },
  );

  await runTurnAt('Hi.', null);

  const first = ctx.frames.at(-1);

  invariant(first?.type === 'ended');

  const firstCount = ctx.frames.length;

  await runTurnAt('What do I need?', first.boundary);

  const refusedCount = ctx.frames.length;

  await runTurnAt('What do I need?', first.boundary);

  const messages = JSON.stringify(ctx.model.requests.at(-1)?.body?.messages);

  expect({
    refused: ctx.frames.slice(firstCount, refusedCount),
    hasError: messages.includes('API Error'),
    hasReason: messages.includes('Weekly allowance'),
    last: ctx.frames.findLast((frame) => frame.type === 'assistant'),
  }).toStrictEqual({
    refused: [
      {
        type: 'failed',
        reason: 'model_api',
        error: 'quota',
        detail: 'API Error: Request rejected (429) · Weekly allowance used up',
      },
    ],
    hasError: false,
    hasReason: false,
    last: {
      type: 'assistant',
      messageID: expect.toBeString(),
      text: 'You need milk.',
      toolUses: [],
    },
  });
});

test('it fails a resumed turn with only its failure frame when the model API refuses the call', async () => {
  const ctx = await setupTest();

  const runTurnAt = (text: string, resume: SessionPoint | null | undefined) =>
    runTurn(
      buildMockTurnFrame({
        profile: { baseURL: ctx.model.url },
        resume,
        input: [{ uuid: crypto.randomUUID(), text }],
      }),
      { ...ctx.deps, toolServer: createStubToolServer().config },
    );

  ctx.model.addReplies(
    { text: 'Hello.' },
    {
      apiError: {
        status: 429,
        type: 'rate_limit_error',
        message: 'Weekly allowance used up',
        retryAfterSeconds: 3600,
      },
    },
  );

  await runTurnAt('Hi.', null);

  const first = ctx.frames.at(-1);
  const firstCount = ctx.frames.length;

  invariant(first?.type === 'ended');

  await runTurnAt('What do I need?', first.boundary);

  expect(ctx.frames.slice(firstCount)).toStrictEqual([
    {
      type: 'failed',
      reason: 'model_api',
      error: 'quota',
      detail: 'API Error: Request rejected (429) · Weekly allowance used up',
    },
  ]);
});

test('it ends the turn with the overflow reason when the model API refuses a prompt past its window', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({ refusal: 'prompt is too long: 210000 tokens > 200000 maximum' });

  await runTurn(buildMockTurnFrame({ profile: { baseURL: ctx.model.url } }), ctx.deps);

  expect(ctx.frames.at(-1)).toMatchObject({
    type: 'ended',
    outcome: 'overflow',
    isError: true,
    terminalReason: 'prompt_too_long',
  });
});

test('it ends an overflowed turn at its last chain entry before the overflow message', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies(
    { toolUse: { name: 'mcp__nixie__note_read', input: { name: 'garden' } } },
    { refusal: 'prompt is too long: 210000 tokens > 200000 maximum' },
  );

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'Read the garden note.' }],
    }),
    ctx.deps,
  );

  const ended = ctx.frames.at(-1);

  if (ended?.type !== 'ended') {
    throw new Error('the turn did not end');
  }

  invariant(ended.boundary);

  const sessionID = ended.boundary.sessionID;
  const messageID = ended.boundary.messageID;

  const files = await readdir(join(ctx.home, '.claude', 'projects'), { recursive: true });

  const transcript = await Bun.file(
    join(
      ctx.home,
      '.claude',
      'projects',
      files.find((path) => path.endsWith(`${sessionID}.jsonl`)) ?? '',
    ),
  ).text();

  expect(ended.terminalReason).toBe('prompt_too_long');

  expect(
    JSON.parse(
      transcript.split('\n').find((line) => line.includes(`"uuid":"${messageID}"`)) ?? 'null',
    ),
  ).toMatchObject({ type: 'user', message: { content: [{ type: 'tool_result' }] } });
});

test('it ends an overflowed turn at its resume point when the overflow is its first chain entry', async () => {
  const ctx = await setupTest();

  const runTurnAt = async (text: string, resume: SessionPoint | null | undefined) => {
    await runTurn(
      buildMockTurnFrame({
        profile: { baseURL: ctx.model.url },
        resume,
        input: [{ uuid: crypto.randomUUID(), text }],
      }),
      { ...ctx.deps, toolServer: createStubToolServer().config },
    );

    const last = ctx.frames.at(-1);

    if (last?.type !== 'ended') {
      throw new Error('the turn did not end');
    }

    return last;
  };

  ctx.model.addReplies(
    { text: 'APPLE' },
    { refusal: 'prompt is too long: 210000 tokens > 200000 maximum' },
  );

  const first = await runTurnAt('one', null);
  const overflowed = await runTurnAt('two', first.boundary);

  expect(overflowed.terminalReason).toBe('prompt_too_long');
  expect(overflowed.boundary).toStrictEqual(first.boundary);
});

test('it passes a message into the running turn at the next tool boundary and reports it read', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies(
    { toolUse: { name: 'mcp__nixie__note_wait', input: {} } },
    { text: 'Noted.' },
  );

  const turn = runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'Watch my note.' }],
    }),
    { ...ctx.deps, messages: ctx.channel.readable },
  );

  onTestFinished(async () => {
    ctx.tools.release();

    await turn;
  });

  await ctx.tools.waitForHeldCall();

  await Promise.all([
    ctx.channel.writable
      .getWriter()
      .write({ uuid: '6e697869-0000-8000-8000-000000000002', text: 'Also buy eggs.' }),
    ctx.recorder.waitForQueued('6e697869-0000-8000-8000-000000000002'),
  ]);

  ctx.tools.release();

  await turn;

  expect(ctx.frames.filter((frame) => frame.type === 'read')).toStrictEqual([
    { type: 'read', uuids: ['6e697869-0000-8000-8000-000000000001'] },
    { type: 'read', uuids: ['6e697869-0000-8000-8000-000000000002'] },
  ]);

  expect(JSON.stringify(ctx.model.requests.at(-1)?.body?.messages)).toInclude('Also buy eggs.');
});

test('it ends an interrupted turn at its last chain entry, and leaves a queued message unread', async () => {
  const ctx = await setupTest();

  const interrupt = new AbortController();

  ctx.model.addReplies({ toolUse: { name: 'mcp__nixie__note_wait', input: {} } });

  const turn = runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'Watch my note.' }],
    }),
    { ...ctx.deps, messages: ctx.channel.readable, interrupt: interrupt.signal },
  );

  onTestFinished(async () => {
    ctx.tools.release();

    await turn;
  });

  await ctx.tools.waitForHeldCall();

  await Promise.all([
    ctx.channel.writable
      .getWriter()
      .write({ uuid: '6e697869-0000-8000-8000-000000000002', text: 'Also buy eggs.' }),
    ctx.recorder.waitForQueued('6e697869-0000-8000-8000-000000000002'),
  ]);

  interrupt.abort();

  await turn;

  expect(ctx.frames.filter((frame) => frame.type === 'read')).toStrictEqual([
    { type: 'read', uuids: ['6e697869-0000-8000-8000-000000000001'] },
  ]);

  expect(ctx.frames.at(-1)).toMatchObject({
    type: 'ended',
    outcome: 'interrupted',
    boundary: {
      harness: 'agent-sdk',
      sessionID: expect.toBeString(),
      messageID: expect.toBeString(),
    },
  });
});

test('it ends a turn at its last chain entry when the model calls reach the turn limit', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies(
    { toolUse: { name: 'mcp__nixie__note_read', input: { name: 'groceries' } } },
    { toolUse: { name: 'mcp__nixie__note_read', input: { name: 'pantry' } } },
    { text: 'You need milk.' },
  );

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      limits: { modelCalls: 1, toolCallWaitMs: null },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'What do I need?' }],
    }),
    ctx.deps,
  );

  expect({
    requests: ctx.model.requests.length,
    ended: ctx.frames.at(-1),
  }).toStrictEqual({
    requests: 1,
    ended: expect.objectContaining({
      type: 'ended',
      outcome: 'limit',
      boundary: expect.objectContaining({ harness: 'agent-sdk' }),
    }),
  });
});

test('it ends a turn cleanly when an interrupt lands as the turn ends', async () => {
  const ctx = await setupTest();

  const interrupt = new AbortController();

  ctx.model.addReplies({ text: 'Noted.' });

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'Note the time.' }],
    }),
    {
      ...ctx.deps,
      interrupt: interrupt.signal,
      emit: async (frame) => {
        await ctx.deps.emit(frame);

        if (frame.type === 'ended') {
          interrupt.abort();
        }
      },
    },
  );

  expect(ctx.frames.at(-1)).toMatchObject({ type: 'ended', outcome: 'finished' });
});

test('it starts the next turn from the message an interrupt left unread, resumed after the interrupted turn', async () => {
  const ctx = await setupTest();

  const interrupt = new AbortController();

  ctx.model.addReplies(
    { toolUse: { name: 'mcp__nixie__note_wait', input: {} } },
    { text: 'Eggs are on the list.' },
  );

  const first = runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'Watch my note.' }],
    }),
    { ...ctx.deps, messages: ctx.channel.readable, interrupt: interrupt.signal },
  );

  onTestFinished(async () => {
    ctx.tools.release();

    await first;
  });

  await ctx.tools.waitForHeldCall();

  interrupt.abort();

  await first;

  const ended = ctx.frames.at(-1);

  invariant(ended?.type === 'ended');

  const firstFrames = ctx.frames.length;

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      resume: ended.boundary,
      input: [{ uuid: '6e697869-0000-8000-8000-000000000002', text: 'Also buy eggs.' }],
    }),
    { ...ctx.deps, toolServer: createStubToolServer().config },
  );

  const messages = JSON.stringify(ctx.model.requests.at(-1)?.body?.messages);

  expect(ctx.frames.slice(firstFrames).filter((frame) => frame.type === 'read')).toStrictEqual([
    { type: 'read', uuids: ['6e697869-0000-8000-8000-000000000002'] },
  ]);

  expect(messages).toInclude('Watch my note.');
  expect(messages).toInclude('Also buy eggs.');
  expect(ctx.frames.at(-1)).toMatchObject({ type: 'ended', outcome: 'finished' });
});

test('it fails the turn with the error its host message stream throws', async () => {
  const ctx = await setupTest();

  const writer = ctx.channel.writable.getWriter();

  ctx.model.addReplies({ text: 'Hello.' });
  void writer.abort(new Error('a turn is already running'));

  expect(
    runTurn(buildMockTurnFrame({ profile: { baseURL: ctx.model.url } }), {
      ...ctx.deps,
      messages: ctx.channel.readable,
    }),
  ).rejects.toThrow('a turn is already running');
});

test('it fails the turn at once when the host message stream throws during a held tool call', async () => {
  const ctx = await setupTest();

  const writer = ctx.channel.writable.getWriter();

  ctx.model.addReplies(
    { toolUse: { name: 'mcp__nixie__note_wait', input: {} } },
    { text: 'Noted.' },
  );

  const turn = runTurn(buildMockTurnFrame({ profile: { baseURL: ctx.model.url } }), {
    ...ctx.deps,
    messages: ctx.channel.readable,
  });

  onTestFinished(async () => {
    ctx.tools.release();

    await Promise.allSettled([turn]);
  });

  await ctx.tools.waitForHeldCall();

  void writer.abort(new Error('a turn is already running'));
  expect(turn).rejects.toThrow('a turn is already running');
});

test('it resumes at a boundary on a new session that holds nothing after the boundary', async () => {
  const ctx = await setupTest();

  const runTurnAt = async (text: string, resume: SessionPoint | null | undefined) => {
    await runTurn(
      buildMockTurnFrame({
        profile: { baseURL: ctx.model.url },
        resume,
        input: [{ uuid: crypto.randomUUID(), text }],
      }),
      { ...ctx.deps, toolServer: createStubToolServer().config },
    );

    const last = ctx.frames.at(-1);

    if (last?.type !== 'ended') {
      throw new Error('the turn did not end');
    }

    invariant(last.boundary);

    return last.boundary;
  };

  ctx.model.addReplies({ text: 'APPLE' }, { text: 'BANANA' }, { text: 'CHERRY' });

  const first = await runTurnAt('one', null);

  await runTurnAt('two', first);

  const rerun = await runTurnAt('three', first);

  const messages = JSON.stringify(ctx.model.requests.at(-1)?.body?.messages);

  expect(messages).toInclude('APPLE');
  expect(messages).not.toInclude('BANANA');
  expect(rerun.sessionID).not.toBe(first.sessionID);
});

test('it sends the system prompt of each turn on a resumed session, not the one the session began with', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({ text: 'APPLE' }, { text: 'BANANA' });

  await runTurn(
    buildMockTurnFrame({ profile: { baseURL: ctx.model.url }, systemPrompt: 'You are nixie.' }),
    { ...ctx.deps, toolServer: createStubToolServer().config },
  );

  const first = ctx.frames.at(-1);

  if (first?.type !== 'ended') {
    throw new Error('the first turn did not end');
  }

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      resume: first.boundary,
      systemPrompt: 'You are nixie. Pinned: the spare key sits under the blue flowerpot.',
    }),
    { ...ctx.deps, toolServer: createStubToolServer().config },
  );

  const system = JSON.stringify(ctx.model.requests.at(-1)?.body?.system);

  expect(system).toInclude('Pinned: the spare key sits under the blue flowerpot.');
});

test('it offers the model the changed form of a tool on the next turn of a resumed session', async () => {
  const ctx = await setupTest();

  const tools = startStubChangingToolServer({
    description: 'Reads a note by its name.',
    inputSchema: { properties: { name: { type: 'string' } } },
  });

  onTestFinished(() => tools.stop());

  ctx.model.addReplies({ text: 'APPLE' }, { text: 'BANANA' });

  await runTurn(buildMockTurnFrame({ profile: { baseURL: ctx.model.url } }), {
    ...ctx.deps,
    toolServer: tools.config,
  });

  const first = ctx.frames.at(-1);

  if (first?.type !== 'ended') {
    throw new Error('the first turn did not end');
  }

  tools.changeTool({
    description: 'Reads a note by its short ID.',
    inputSchema: { properties: { noteID: { type: 'string' } }, required: ['noteID'] },
  });

  await runTurn(
    buildMockTurnFrame({ profile: { baseURL: ctx.model.url }, resume: first.boundary }),
    { ...ctx.deps, toolServer: tools.config },
  );

  const modelCalls = ctx.model.requests.filter((request) => request.path === '/v1/messages');

  expect(modelCalls).toHaveLength(2);

  expect(modelCalls[1]?.body?.tools).toContainEqual({
    name: 'mcp__nixie__note_read',
    description: 'Reads a note by its short ID.',
    input_schema: {
      type: 'object',
      properties: { noteID: { type: 'string' } },
      required: ['noteID'],
    },
  });
});

test('it offers the model the listed form of a tool at the next step of a turn when the server sends no notice', async () => {
  const ctx = await setupTest();

  const tools = startStubChangingToolServer({
    description: 'Reads a note by its name.',
    inputSchema: { properties: { name: { type: 'string' } } },
  });

  onTestFinished(() => tools.stop());

  ctx.model.addReplies(
    { toolUse: { name: 'mcp__nixie__note_wait', input: {} } },
    { text: 'Noted.' },
  );

  const turn = runTurn(buildMockTurnFrame({ profile: { baseURL: ctx.model.url } }), {
    ...ctx.deps,
    toolServer: tools.config,
  });

  await tools.waitForHeldCall();

  tools.changeTool({
    description: 'Reads a note by its short ID.',
    inputSchema: { properties: { noteID: { type: 'string' } }, required: ['noteID'] },
  });

  tools.release();

  await turn;

  const modelCalls = ctx.model.requests.filter((request) => request.path === '/v1/messages');

  expect(modelCalls).toHaveLength(2);

  expect(modelCalls[1]?.body?.tools).toContainEqual({
    name: 'mcp__nixie__note_read',
    description: 'Reads a note by its name.',
    input_schema: { type: 'object', properties: { name: { type: 'string' } } },
  });
});

test('it offers the model the changed form of a tool at the next step of a turn once the CLI lists the tools after a notice', async () => {
  const ctx = await setupTest();

  const tools = startStubChangingToolServer({
    description: 'Reads a note by its name.',
    inputSchema: { properties: { name: { type: 'string' } } },
  });

  onTestFinished(() => tools.stop());

  ctx.model.addReplies(
    { toolUse: { name: 'mcp__nixie__note_wait', input: {} } },
    { text: 'Noted.' },
  );

  const turn = runTurn(buildMockTurnFrame({ profile: { baseURL: ctx.model.url } }), {
    ...ctx.deps,
    toolServer: tools.config,
  });

  await tools.waitForHeldCall();

  tools.changeTool({
    description: 'Reads a note by its short ID.',
    inputSchema: { properties: { noteID: { type: 'string' } }, required: ['noteID'] },
  });

  await tools.notifyToolsChanged();

  tools.release();

  await turn;

  const modelCalls = ctx.model.requests.filter((request) => request.path === '/v1/messages');

  expect(modelCalls).toHaveLength(2);

  expect(modelCalls[1]?.body?.tools).toContainEqual({
    name: 'mcp__nixie__note_read',
    description: 'Reads a note by its short ID.',
    input_schema: {
      type: 'object',
      properties: { noteID: { type: 'string' } },
      required: ['noteID'],
    },
  });
});

test('it never compacts the session itself when a call reads past the profile window', async () => {
  const ctx = await setupTest();

  const runTurnAt = async (text: string, resume: SessionPoint | null | undefined) => {
    await runTurn(
      buildMockTurnFrame({
        profile: { baseURL: ctx.model.url, contextTokens: 100_000 },
        resume,
        input: [{ uuid: crypto.randomUUID(), text }],
      }),
      { ...ctx.deps, toolServer: createStubToolServer().config },
    );
  };

  ctx.model.addReplies(
    { toolUse: { name: 'mcp__nixie__note_read', input: { name: 'a' } }, inputTokens: 150_000 },
    { text: 'CHERRY' },
  );

  await runTurnAt('three', null);

  expect(ctx.frames.filter((frame) => frame.type !== 'read')).toMatchObject([
    { type: 'assistant', text: '' },
    { type: 'call', usage: { uncachedInputTokens: 150_000 } },
    { type: 'assistant', text: 'CHERRY' },
    { type: 'call', usage: { uncachedInputTokens: 10 } },
    { type: 'ended', context: { window: 100_000 } },
  ]);
});

test('it reports each model call with its own usage, carrying no count from the call before it', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies(
    {
      toolUse: { name: 'mcp__nixie__note_read', input: { name: 'groceries' } },
      cacheReadTokens: 3000,
      cacheWriteTokens: 4000,
    },
    { text: 'You need milk.' },
  );

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000002', text: 'What do I need?' }],
    }),
    ctx.deps,
  );

  expect(ctx.frames.filter((frame) => frame.type === 'call')).toStrictEqual([
    {
      type: 'call',
      usage: {
        uncachedInputTokens: 10,
        cacheReadTokens: 3000,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 4000,
        outputTokens: 5,
      },
    },
    {
      type: 'call',
      usage: {
        uncachedInputTokens: 10,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 5,
      },
    },
  ]);
});

test('it reports a session to resume that is not on the guest disk as missing', async () => {
  const ctx = await setupTest();

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      resume: {
        harness: 'agent-sdk',
        sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
        messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
      },
    }),
    ctx.deps,
  );

  expect(ctx.frames).toStrictEqual([
    {
      type: 'failed',
      reason: 'session_missing',
      detail: 'No conversation found with session ID: 7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
    },
  ]);
});

test('it reports a session whose transcript holds a compaction after its boundary as missing, with no query', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({ text: 'APPLE' });

  await runTurn(buildMockTurnFrame({ profile: { baseURL: ctx.model.url } }), ctx.deps);

  const ended = ctx.frames.find((frame) => frame.type === 'ended');

  invariant(ended?.boundary);

  const boundary = ended.boundary;

  const files = await readdir(join(ctx.home, '.claude', 'projects'), { recursive: true });

  const transcript = files.find((path) => path.endsWith(`${boundary.sessionID}.jsonl`));

  invariant(transcript !== undefined);

  await appendFile(
    join(ctx.home, '.claude', 'projects', transcript),
    `${JSON.stringify({ type: 'system', subtype: 'compact_boundary', uuid: crypto.randomUUID() })}\n`,
  );

  ctx.frames.length = 0;

  await runTurn(
    buildMockTurnFrame({ profile: { baseURL: ctx.model.url }, resume: ended.boundary }),
    ctx.deps,
  );

  expect([ctx.frames, ctx.recorder.options.length]).toStrictEqual([
    [
      {
        type: 'failed',
        reason: 'session_missing',
        detail: 'the session transcript is compacted past its boundary or unreadable',
      },
    ],
    1,
  ]);
});

test('it reports a resume at a message the session lacks as missing', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({ text: 'APPLE' });

  await runTurn(buildMockTurnFrame({ profile: { baseURL: ctx.model.url } }), ctx.deps);

  const ended = ctx.frames.find((frame) => frame.type === 'ended');

  invariant(ended?.boundary);

  ctx.frames.length = 0;

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      resume: { ...ended.boundary, messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002' },
    }),
    ctx.deps,
  );

  expect(ctx.frames).toStrictEqual([
    {
      type: 'failed',
      reason: 'session_missing',
      detail: expect.stringMatching(/^No message found with message\.uuid of: /u),
    },
  ]);
});

test.each([
  'No conversation found with session ID: 7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
  'No message found with message.uuid of: 7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
  'Resume rejected by --resume-drops-turn: the resume would drop a turn',
])(
  'it ends a resumed turn whose query fails with "%s" in one session_missing frame',
  async (failure) => {
    const ctx = await setupTest();

    ctx.model.addReplies({ text: 'APPLE' });

    await runTurn(buildMockTurnFrame({ profile: { baseURL: ctx.model.url } }), ctx.deps);

    const ended = ctx.frames.find((frame) => frame.type === 'ended');

    invariant(ended?.boundary);

    ctx.frames.length = 0;

    ctx.model.addReplies({ text: 'BANANA' });

    await runTurn(
      buildMockTurnFrame({ profile: { baseURL: ctx.model.url }, resume: ended.boundary }),
      {
        ...ctx.deps,
        runQuery: makeFailedQuery(failure),
      },
    );

    expect(
      ctx.frames.filter((frame) => frame.type === 'failed' || frame.type === 'ended'),
    ).toStrictEqual([{ type: 'failed', reason: 'session_missing', detail: failure }]);
  },
);

test('it reports an error_during_execution result of another message as an error, not a missing session', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({ text: 'APPLE' });

  await runTurn(buildMockTurnFrame({ profile: { baseURL: ctx.model.url } }), {
    ...ctx.deps,
    runQuery: makeFailedQuery('the tool crashed'),
  });

  expect(ctx.frames.at(-1)).toStrictEqual({
    type: 'failed',
    reason: 'error',
    detail: 'the tool crashed',
  });
});

test('it keeps only the session it resumes and the fork it writes on the guest disk', async () => {
  const ctx = await setupTest();

  const runTurnAt = async (text: string, resume: SessionPoint | null | undefined) => {
    await runTurn(
      buildMockTurnFrame({
        profile: { baseURL: ctx.model.url },
        resume,
        input: [{ uuid: crypto.randomUUID(), text }],
      }),
      { ...ctx.deps, toolServer: createStubToolServer().config },
    );

    const last = ctx.frames.at(-1);

    if (last?.type !== 'ended') {
      throw new Error('the turn did not end');
    }

    invariant(last.boundary);

    return last.boundary;
  };

  ctx.model.addReplies({ text: 'APPLE' }, { text: 'BANANA' }, { text: 'CHERRY' });

  const first = await runTurnAt('one', null);
  const second = await runTurnAt('two', first);
  const third = await runTurnAt('three', second);
  const files = await readdir(join(ctx.home, '.claude', 'projects'), { recursive: true });

  expect(
    files.filter((path) => path.endsWith('.jsonl')).map((path) => basename(path)),
  ).toIncludeSameMembers([`${second.sessionID}.jsonl`, `${third.sessionID}.jsonl`]);
});

test('it gives the model nixie’s system prompt alone and the provider order on a turn outside Claude', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies({ text: 'hello' });

  await runTurn(
    buildMockTurnFrame({
      profile: {
        baseURL: ctx.model.url,
        model: 'glm-test-1',
        requestRewrite: { providerPin: 'z-ai' },
      },
      systemPrompt: 'You are nixie.',
    }),
    ctx.deps,
  );

  const body = ctx.model.requests.at(-1)?.body;

  expect(ctx.frames.map((frame) => frame.type)).toContain('ended');

  expect(body?.system).toStrictEqual([
    { type: 'text', text: 'You are nixie.', cache_control: { type: 'ephemeral' } },
  ]);

  expect(body).toMatchObject({ provider: { order: ['z-ai'], allow_fallbacks: false } });
});

test('it sends one failed frame with the refusal text when the rewriter refuses a request of a turn', async () => {
  const ctx = await setupTest();

  await runTurn(
    buildMockTurnFrame({
      profile: {
        baseURL: ctx.model.url,
        model: 'glm-test-1',
        requestRewrite: { providerPin: null },
      },
      systemPrompt: 'You are nixie.',
    }),
    {
      ...ctx.deps,
      runQuery: (params) =>
        query({
          ...params,
          options: { ...params.options, systemPrompt: 'You are somebody else.' },
        }),
    },
  );

  expect(ctx.frames).toStrictEqual([
    {
      type: 'failed',
      reason: 'error',
      detail:
        "nixie refused a model request to glm-test-1: no tail of its 3 system blocks equals nixie's system prompt, so nixie cannot show that the CLI's blocks are gone",
    },
  ]);

  expect(ctx.model.requests).toStrictEqual([]);
});

test('it sends failed with the bind error and starts no CLI when the rewriter cannot bind', async () => {
  const ctx = await setupTest();

  const taken = startStubModel();

  onTestFinished(() => taken.stop());

  await runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url, requestRewrite: { providerPin: null } },
    }),
    { ...ctx.deps, rewriter: { port: Number(new URL(taken.url).port) } },
  );

  expect(ctx.frames).toStrictEqual([
    {
      type: 'failed',
      reason: 'error',
      detail: expect.toStartWith('the request rewriter could not start'),
    },
  ]);

  expect(ctx.recorder.options).toStrictEqual([]);
});

test('it cuts the reply in flight for a message that cuts, and the next request holds the message', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies(
    { text: 'A clock is a device that', isEndless: true },
    { text: 'PINEAPPLE noted.' },
  );

  const turn = runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'Explain how a clock works.' }],
    }),
    { ...ctx.deps, messages: ctx.channel.readable },
  );

  await ctx.recorder.waitForText();

  await ctx.channel.writable.getWriter().write({
    uuid: '6e697869-0000-8000-8000-000000000002',
    text: 'Include the word PINEAPPLE.',
    cutsCall: true,
  });

  await turn;

  expect(ctx.model.requests).toHaveLength(2);
  expect(JSON.stringify(ctx.model.requests.at(-1)?.body?.messages)).toInclude('PINEAPPLE.');
  expect(JSON.stringify(ctx.frames)).not.toInclude('A clock is a device that');

  expect(
    ctx.frames.flatMap((frame) => (frame.type === 'read' ? frame.uuids : [])),
  ).toIncludeSameMembers([
    '6e697869-0000-8000-8000-000000000001',
    '6e697869-0000-8000-8000-000000000002',
  ]);

  expect(ctx.frames.filter((frame) => frame.type === 'ended')).toStrictEqual([
    expect.objectContaining({
      outcome: 'finished',
      cutCalls: 1,
      boundary: expect.toBeObject(),
    }),
  ]);

  expect(ctx.frames.some((frame) => frame.type === 'failed')).toBeFalse();
  expect(ctx.frames.filter((frame) => frame.type === 'call')).toHaveLength(2);
});

test('it reads a burst of 3 messages that cut in one request', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies(
    { text: 'A clock is a device that', isEndless: true },
    { text: 'Burst noted.' },
  );

  const turn = runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'Explain how a clock works.' }],
    }),
    { ...ctx.deps, messages: ctx.channel.readable },
  );

  await ctx.recorder.waitForText();

  const writer = ctx.channel.writable.getWriter();

  await writer.write({
    uuid: '6e697869-0000-8000-8000-000000000002',
    text: 'Burst one.',
    cutsCall: true,
  });

  await writer.write({
    uuid: '6e697869-0000-8000-8000-000000000003',
    text: 'Burst two.',
    cutsCall: true,
  });

  await writer.write({
    uuid: '6e697869-0000-8000-8000-000000000004',
    text: 'Burst three.',
    cutsCall: true,
  });

  await turn;

  const messages = JSON.stringify(ctx.model.requests.at(-1)?.body?.messages);

  expect(ctx.model.requests).toHaveLength(2);
  expect(messages).toInclude('Burst one.');
  expect(messages).toInclude('Burst two.');
  expect(messages).toInclude('Burst three.');

  expect(
    ctx.frames.flatMap((frame) => (frame.type === 'read' ? frame.uuids : [])),
  ).toIncludeSameMembers([
    '6e697869-0000-8000-8000-000000000001',
    '6e697869-0000-8000-8000-000000000002',
    '6e697869-0000-8000-8000-000000000003',
    '6e697869-0000-8000-8000-000000000004',
  ]);

  expect(ctx.frames.at(-1)).toMatchObject({ type: 'ended', outcome: 'finished' });
});

test('it sends no frame for the reply a message cut, and none of its reasoning summary', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies(
    {
      text: 'A clock is a device that',
      isEndless: true,
      thinking: { summary: 'I plan a long clock answer.', signature: 'c2ln', thinkingTokens: 20 },
    },
    { text: 'Short answer.' },
  );

  const turn = runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'Explain how a clock works.' }],
    }),
    { ...ctx.deps, messages: ctx.channel.readable },
  );

  await ctx.recorder.waitForText();

  await ctx.channel.writable.getWriter().write({
    uuid: '6e697869-0000-8000-8000-000000000002',
    text: 'Keep it short.',
    cutsCall: true,
  });

  await turn;

  const assistants = ctx.frames.flatMap((frame) => (frame.type === 'assistant' ? [frame] : []));

  expect(assistants).toStrictEqual([
    { type: 'assistant', messageID: expect.toBeString(), text: 'Short answer.', toolUses: [] },
  ]);
});

test('it does not cut the reply in flight for a message that does not cut', async () => {
  const ctx = await setupTest();

  const interrupt = new AbortController();

  ctx.model.addReplies({ text: 'A clock is a device that', isEndless: true });

  const turn = runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'Explain how a clock works.' }],
    }),
    { ...ctx.deps, messages: ctx.channel.readable, interrupt: interrupt.signal },
  );

  await ctx.recorder.waitForText();

  await Promise.all([
    ctx.channel.writable
      .getWriter()
      .write({ uuid: '6e697869-0000-8000-8000-000000000002', text: 'Also buy eggs.' }),
    ctx.recorder.waitForQueued('6e697869-0000-8000-8000-000000000002'),
  ]);

  expect(ctx.model.requests).toHaveLength(1);

  interrupt.abort();

  await turn;

  expect(ctx.frames.at(-1)).toMatchObject({ type: 'ended', outcome: 'interrupted' });
  expect(ctx.frames.at(-1)).not.toHaveProperty('cutCalls');
});

test('it does not cut while a tool call runs, and reads the message at the tool boundary', async () => {
  const ctx = await setupTest();

  ctx.model.addReplies(
    { toolUse: { name: 'mcp__nixie__note_wait', input: {} } },
    { text: 'Noted.' },
  );

  const turn = runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'Watch my note.' }],
    }),
    { ...ctx.deps, messages: ctx.channel.readable },
  );

  onTestFinished(async () => {
    ctx.tools.release();

    await turn;
  });

  await ctx.tools.waitForHeldCall();

  await Promise.all([
    ctx.channel.writable.getWriter().write({
      uuid: '6e697869-0000-8000-8000-000000000002',
      text: 'Also buy eggs.',
      cutsCall: true,
    }),
    ctx.recorder.waitForQueued('6e697869-0000-8000-8000-000000000002'),
  ]);

  ctx.tools.release();

  await turn;

  expect(ctx.model.requests).toHaveLength(2);
  expect(JSON.stringify(ctx.model.requests.at(-1)?.body?.messages)).toInclude('Also buy eggs.');
  expect(ctx.frames.at(-1)).not.toHaveProperty('cutCalls');
  expect(ctx.frames.at(-1)).toMatchObject({ type: 'ended', outcome: 'finished' });
});

test('it still ends the turn at a host interrupt that lands as a message cuts the reply', async () => {
  const ctx = await setupTest();

  const interrupt = new AbortController();

  ctx.model.addReplies(
    { text: 'A clock is a device that', isEndless: true },
    { text: 'Still talking.', isEndless: true },
  );

  const turn = runTurn(
    buildMockTurnFrame({
      profile: { baseURL: ctx.model.url },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000001', text: 'Explain how a clock works.' }],
    }),
    { ...ctx.deps, messages: ctx.channel.readable, interrupt: interrupt.signal },
  );

  await ctx.recorder.waitForText();

  await Promise.all([
    ctx.channel.writable.getWriter().write({
      uuid: '6e697869-0000-8000-8000-000000000002',
      text: 'Stop talking.',
      cutsCall: true,
    }),
    ctx.recorder.waitForQueued('6e697869-0000-8000-8000-000000000002'),
  ]);

  interrupt.abort();

  await turn;

  expect(ctx.frames.at(-1)).toMatchObject({ type: 'ended', outcome: 'interrupted' });
  expect(ctx.frames.some((frame) => frame.type === 'failed')).toBeFalse();
});

test('it sends ToolSearch, leaves a deferred tool out of tools and names it in the deferred-tools note on a Claude profile', async () => {
  const ctx = await setupTest();

  const deferring = startStubDeferringToolServer();

  onTestFinished(() => deferring.stop());

  ctx.model.addReplies({ text: 'Hello.' });

  await runTurn(
    buildMockTurnFrame({ profile: { model: 'claude-sonnet-5-5', baseURL: ctx.model.url } }),
    { ...ctx.deps, toolServer: deferring.config },
  );

  const body = ctx.model.requests.find((request) => request.path === '/v1/messages')?.body;

  expect(body?.tools?.map((tool) => tool.name)).toIncludeAllMembers([
    'ToolSearch',
    'mcp__nixie__note_read',
  ]);

  expect(body?.tools?.map((tool) => tool.name)).not.toContain('mcp__nixie__note_archive');
  expect(JSON.stringify(body?.messages)).toContain('mcp__nixie__note_archive');
});

test('it sends a loaded tool in full on a Claude profile', async () => {
  const ctx = await setupTest();

  const deferring = startStubDeferringToolServer();

  onTestFinished(() => deferring.stop());

  ctx.model.addReplies({ text: 'Hello.' });

  await runTurn(
    buildMockTurnFrame({ profile: { model: 'claude-sonnet-5-5', baseURL: ctx.model.url } }),
    { ...ctx.deps, toolServer: deferring.config },
  );

  const noteRead = ctx.model.requests
    .find((request) => request.path === '/v1/messages')
    ?.body?.tools?.find((tool) => tool.name === 'mcp__nixie__note_read');

  expect(noteRead).toMatchObject({
    description: 'Reads a note by its name.',
    input_schema: { type: 'object', properties: { name: { type: 'string' } } },
  });
});

test('it sends ToolSearch and a loaded tool in full and leaves a deferred tool out on a profile outside Claude', async () => {
  const ctx = await setupTest();

  const deferring = startStubDeferringToolServer();

  onTestFinished(() => deferring.stop());

  ctx.model.addReplies(
    { toolUse: { name: 'ToolSearch', input: { query: 'select:mcp__nixie__note_archive' } } },
    { toolUse: { name: 'mcp__nixie__note_archive', input: { name: 'groceries' } } },
    { text: 'Archived.' },
  );

  await runTurn(
    buildMockTurnFrame({
      profile: {
        model: 'glm-test-1',
        baseURL: ctx.model.url,
        requestRewrite: { providerPin: null },
      },
      systemPrompt: 'You are nixie.',
    }),
    { ...ctx.deps, toolServer: deferring.config },
  );

  const requests = ctx.model.requests.filter((request) => request.path === '/v1/messages');
  const firstTools = requests[0]?.body?.tools;
  const allTools = requests.flatMap((request) => request.body?.tools ?? []);

  const afterSearch = requests[1]?.body?.tools?.find(
    (tool) => tool.name === 'mcp__nixie__note_archive',
  );

  expect(firstTools?.map((tool) => tool.name)).toContain('ToolSearch');

  expect(firstTools?.find((tool) => tool.name === 'mcp__nixie__note_read')).toMatchObject({
    description: 'Reads a note by its name.',
    input_schema: { type: 'object', properties: { name: { type: 'string' } } },
  });

  expect(firstTools?.map((tool) => tool.name)).not.toContain('mcp__nixie__note_archive');
  expect(allTools.map((tool) => tool.name)).not.toContain('DeferredToolPlaceholder');
  expect(allTools.filter((tool) => 'defer_loading' in tool)).toStrictEqual([]);
  expect(afterSearch).toMatchObject({ description: 'Moves a note into the archive.' });
  expect(deferring.calls).toStrictEqual(['note_archive']);
});

test('it reaches the tool server with a tool that a select search loaded', async () => {
  const ctx = await setupTest();

  const deferring = startStubDeferringToolServer();

  onTestFinished(() => deferring.stop());

  ctx.model.addReplies(
    { toolUse: { name: 'ToolSearch', input: { query: 'select:mcp__nixie__note_archive' } } },
    { toolUse: { name: 'mcp__nixie__note_archive', input: { name: 'groceries' } } },
    { text: 'Archived.' },
  );

  await runTurn(
    buildMockTurnFrame({ profile: { model: 'claude-sonnet-5-5', baseURL: ctx.model.url } }),
    { ...ctx.deps, toolServer: deferring.config },
  );

  const afterSearch = ctx.model.requests
    .filter((request) => request.path === '/v1/messages')[1]
    ?.body?.tools?.find((tool) => tool.name === 'mcp__nixie__note_archive');

  expect(afterSearch).toMatchObject({ description: 'Moves a note into the archive.' });
  expect(deferring.calls).toStrictEqual(['note_archive']);
});

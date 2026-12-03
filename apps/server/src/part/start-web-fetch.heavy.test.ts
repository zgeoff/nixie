import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { buildStubSandboxAdapter, makeStubFetcher } from '@heynixie/connectors/test-utils';
import { createTestCredentials } from '@heynixie/credentials/test-utils';
import { modelsConfigSchema } from '@heynixie/models';
import { sandboxCreatedCodec } from '@heynixie/sandbox';
import { setupTestRecorder } from '@heynixie/sandbox/test-utils';
import { startTestSessionHost } from '@heynixie/sessions/test-utils';
import { startWorkerTool } from '@heynixie/sessions/worker';
import { waitForCondition } from '@heynixie/testing';
import { buildMockToolContext } from '@heynixie/tools/test-utils';
import { decodeFetchRequest } from '@heynixie/wire/fetch';
import invariant from 'tiny-invariant';
import { createSandboxAdapter } from '../sandbox/create-sandbox-adapter';
import { startWebFetch } from './start-web-fetch';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  // onTestFinished runs its callbacks first in, first out, so a sandbox on the stack is destroyed
  // while the recorder's writer still runs.
  onTestFinished(() => stack.disposeAsync());

  const testRecorder = await setupTestRecorder();

  return {
    dataDir: testRecorder.log.writer.dataDir,
    log: testRecorder.log,
    recorder: testRecorder.recorder,
    readSandboxRecords: testRecorder.readSandboxRecords,
    stack,
  };
}

test("it fetches through a new fetcher process in a test build's fetch sandbox, and destroys the sandbox", async () => {
  const ctx = await setupTest();

  const adapter = createSandboxAdapter({
    recorder: ctx.recorder,
    toolTarget: () => ({ path: '/nonexistent.sock' }),
    sandbox: { adapter: 'test' },
    testRootDir: ctx.dataDir,
    hostEnv: {},
  });

  const webFetch = startWebFetch({
    adapter,
    image: 'fetch',
    argv: [process.execPath, join(import.meta.dir, '../../../../guests/fetch/src/main.ts')],
    deniedRanges: [],
    log: ctx.log,
    findSecret: () => null,
    isOwnerTyped: () => Promise.resolve(false),
    logger: () => {},
  });

  ctx.stack.defer(() => webFetch.stop());

  const outcome = await webFetch.tool.run(
    { callID: 'call-1', tool: 'web.fetch', input: { url: 'https://localhost/' }, toolUseID: null },
    {
      callSequence: 1,
      run: {
        runID: 'run-1',
        thread: 'conversation',
        logThread: 'conversation',
        tools: ['web.fetch'],
        model: { model: 'model-a', profile: 'chat-direct' },
      },
    },
  );

  await waitForCondition(async () => {
    const left = await ctx.recorder.list('process', 'web_fetch');

    return left.length === 0;
  });

  expect(outcome).toStrictEqual({
    status: 'error',
    message: expect.toBeOneOf([
      'localhost resolves to 127.0.0.1, which is not a public address',
      'localhost resolves to ::1, which is not a public address',
    ]),
    failure: {
      code: 'fetch_refused',
      detail: expect.toBeOneOf([
        'localhost resolves to 127.0.0.1, which is not a public address',
        'localhost resolves to ::1, which is not a public address',
      ]),
    },
  });
});

test("it reads a skill's page through its own fetch sandbox, which refuses a private address", async () => {
  const ctx = await setupTest();

  const adapter = createSandboxAdapter({
    recorder: ctx.recorder,
    toolTarget: () => ({ path: '/nonexistent.sock' }),
    sandbox: { adapter: 'test' },
    testRootDir: ctx.dataDir,
    hostEnv: {},
  });

  const webFetch = startWebFetch({
    adapter,
    image: 'fetch',
    argv: [process.execPath, join(import.meta.dir, '../../../../guests/fetch/src/main.ts')],
    deniedRanges: [],
    log: ctx.log,
    findSecret: () => null,
    isOwnerTyped: () => Promise.resolve(false),
    logger: () => {},
  });

  ctx.stack.defer(() => webFetch.stop());

  const reply = await webFetch.readSkillPage('https://localhost/skills/SKILL.md');

  await waitForCondition(async () => {
    const left = await ctx.recorder.list('process', 'skill_fetch');

    return left.length === 0;
  });

  expect(reply).toStrictEqual({
    kind: 'refused',
    reason: expect.toBeOneOf([
      'localhost resolves to 127.0.0.1, which is not a public address',
      'localhost resolves to ::1, which is not a public address',
    ]),
    isGated: false,
  });
});

test("it returns a skill file past the web fetch's text limit whole", async () => {
  const ctx = await setupTest();

  const adapter = createSandboxAdapter({
    recorder: ctx.recorder,
    toolTarget: () => ({ path: '/nonexistent.sock' }),
    sandbox: { adapter: 'test' },
    testRootDir: ctx.dataDir,
    hostEnv: {},
  });

  const webFetch = startWebFetch({
    adapter,
    image: 'fetch',
    argv: [process.execPath, join(import.meta.dir, '../test-utils/run-stub-fetcher.ts')],
    deniedRanges: [],
    log: ctx.log,
    findSecret: () => null,
    isOwnerTyped: () => Promise.resolve(false),
    logger: () => {},
  });

  ctx.stack.defer(() => webFetch.stop());

  const reply = await webFetch.readSkillPage('https://pages.test/files/30000');

  expect(reply).toMatchObject({ kind: 'page', text: 'x'.repeat(30_000), isTruncated: false });
});

test("it stores a page past the web fetch's text limit whole, in parts of that limit", async () => {
  const ctx = await setupTest();

  const adapter = createSandboxAdapter({
    recorder: ctx.recorder,
    toolTarget: () => ({ path: '/nonexistent.sock' }),
    sandbox: { adapter: 'test' },
    testRootDir: ctx.dataDir,
    hostEnv: {},
  });

  const webFetch = startWebFetch({
    adapter,
    image: 'fetch',
    argv: [process.execPath, join(import.meta.dir, '../test-utils/run-stub-fetcher.ts')],
    deniedRanges: [],
    log: ctx.log,
    findSecret: () => null,
    isOwnerTyped: () => Promise.resolve(false),
    logger: () => {},
  });

  ctx.stack.defer(() => webFetch.stop());

  const run = {
    runID: 'run-1',
    thread: 'conversation',
    logThread: 'conversation',
    tools: ['web.fetch'],
    model: { model: 'model-a', profile: 'chat-direct' },
  };

  const first = await webFetch.tool.run(
    {
      callID: 'call-1',
      tool: 'web.fetch',
      input: { url: 'https://pages.test/files/30000' },
      toolUseID: null,
    },
    { callSequence: 1, run },
  );

  invariant(first.status === 'ok' && typeof first.result['page'] === 'string');

  const second = await webFetch.tool.run(
    {
      callID: 'call-2',
      tool: 'web.fetch',
      input: { page: first.result['page'], part: 2 },
      toolUseID: null,
    },
    { callSequence: 1, run },
  );

  expect(first.result).toStrictEqual({
    url: 'https://pages.test/files/30000',
    status: 200,
    contentType: 'text/plain; charset=utf-8',
    page: expect.any(String),
    part: 1,
    parts: 2,
    text: 'x'.repeat(20_000),
    isTruncated: false,
    blocked: null,
    isCached: false,
  });

  expect(second).toStrictEqual({
    status: 'ok',
    result: { ...first.result, part: 2, text: 'x'.repeat(10_000) },
  });
});

test('it keeps the whole text of a page whose text decodes to 3 times its body bytes, unmarked', async () => {
  const ctx = await setupTest();

  const adapter = createSandboxAdapter({
    recorder: ctx.recorder,
    toolTarget: () => ({ path: '/nonexistent.sock' }),
    sandbox: { adapter: 'test' },
    testRootDir: ctx.dataDir,
    hostEnv: {},
  });

  const webFetch = startWebFetch({
    adapter,
    image: 'fetch',
    argv: [process.execPath, join(import.meta.dir, '../test-utils/run-stub-fetcher.ts')],
    deniedRanges: [],
    log: ctx.log,
    findSecret: () => null,
    isOwnerTyped: () => Promise.resolve(false),
    logger: () => {},
    config: {
      limits: {
        bodyBytes: 1000,
        timeoutMs: 15_000,
        redirects: 5,
        textBytes: 1000,
        imageBytes: 1000,
      },
      sandboxLimits: { vcpus: 1, memoryMiB: 192, diskMiB: 4096 },
      linkPathChars: 24,
      pageStoreBytes: 20_971_520,
      imageLongEdge: 1568,
      cacheMs: 0,
      backoff: { backoffMs: 30_000, backoffCapMs: 300_000, backoffWaitMs: 5000 },
      secretTypedURLCovers: 'redirects',
      packageRegistry: 'https://registry.npmjs.org',
      secretOwnValues: [],
      secretOwnValueMinChars: 8,
    },
  });

  ctx.stack.defer(() => webFetch.stop());

  const outcome = await webFetch.tool.run(
    {
      callID: 'call-1',
      tool: 'web.fetch',
      input: { url: 'https://pages.test/files/3000' },
      toolUseID: null,
    },
    {
      callSequence: 1,
      run: {
        runID: 'run-1',
        thread: 'conversation',
        logThread: 'conversation',
        tools: ['web.fetch'],
        model: { model: 'model-a', profile: 'chat-direct' },
      },
    },
  );

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      url: 'https://pages.test/files/3000',
      status: 200,
      contentType: 'text/plain; charset=utf-8',
      page: expect.any(String),
      part: 1,
      parts: 3,
      text: 'x'.repeat(1000),
      isTruncated: false,
      blocked: null,
      isCached: false,
    },
  });
});

test('it creates the web fetch sandbox and the skill fetch sandbox at the fetch size', async () => {
  const ctx = await setupTest();

  const adapter = createSandboxAdapter({
    recorder: ctx.recorder,
    toolTarget: () => ({ path: '/nonexistent.sock' }),
    sandbox: { adapter: 'test' },
    testRootDir: ctx.dataDir,
    hostEnv: {},
  });

  const webFetch = startWebFetch({
    adapter,
    image: 'fetch',
    argv: [process.execPath, join(import.meta.dir, '../../../../guests/fetch/src/main.ts')],
    deniedRanges: [],
    log: ctx.log,
    findSecret: () => null,
    isOwnerTyped: () => Promise.resolve(false),
    logger: () => {},
    config: {
      limits: {
        bodyBytes: 1000,
        timeoutMs: 15_000,
        redirects: 5,
        textBytes: 1000,
        imageBytes: 1000,
      },
      sandboxLimits: { vcpus: 1, memoryMiB: 192, diskMiB: 4096 },
      linkPathChars: 24,
      pageStoreBytes: 20_971_520,
      imageLongEdge: 1568,
      cacheMs: 0,
      backoff: { backoffMs: 30_000, backoffCapMs: 300_000, backoffWaitMs: 5000 },
      secretTypedURLCovers: 'redirects',
      packageRegistry: 'https://registry.npmjs.org',
      secretOwnValues: [],
      secretOwnValueMinChars: 8,
    },
  });

  ctx.stack.defer(() => webFetch.stop());

  await webFetch.tool.run(
    { callID: 'call-1', tool: 'web.fetch', input: { url: 'https://localhost/' }, toolUseID: null },
    {
      callSequence: 1,
      run: {
        runID: 'run-1',
        thread: 'conversation',
        logThread: 'conversation',
        tools: ['web.fetch'],
        model: { model: 'model-a', profile: 'chat-direct' },
      },
    },
  );

  await webFetch.readSkillPage('https://localhost/skills/SKILL.md');

  const records = await ctx.readSandboxRecords();

  const created = records
    .filter((record) => record.kind === 'sandbox.created')
    .map((record) => sandboxCreatedCodec.decode(record.payload).spec)
    .map((spec) => ({ owner: spec.owner, limits: spec.limits }));

  expect(created).toStrictEqual([
    { owner: 'web_fetch', limits: { vcpus: 1, memoryMiB: 192, diskMiB: 4096 } },
    { owner: 'skill_fetch', limits: { vcpus: 1, memoryMiB: 192, diskMiB: 4096 } },
  ]);
});

test('it gives a worker the page that its web fetch call reads in the fetch sandbox', async () => {
  const ctx = await setupTest();

  const fetchAdapter = createSandboxAdapter({
    recorder: ctx.recorder,
    toolTarget: () => ({ path: '/nonexistent.sock' }),
    sandbox: { adapter: 'test' },
    testRootDir: ctx.dataDir,
    hostEnv: {},
  });

  const webFetch = startWebFetch({
    adapter: fetchAdapter,
    image: 'fetch',
    argv: [process.execPath, join(import.meta.dir, '../test-utils/run-stub-fetcher.ts')],
    deniedRanges: [],
    log: ctx.log,
    findSecret: () => null,
    isOwnerTyped: () => Promise.resolve(false),
    logger: () => {},
  });

  const host = await startTestSessionHost({ tools: [webFetch.tool] });

  ctx.stack.defer(() => webFetch.stop());

  const prices = { input: 3, cache_write: 3.75, cache_write_1h: 6, cached_input: 0.3, output: 15 };

  const profile = {
    harness: 'agent-sdk',
    base_url: 'https://models.example.test',
    credential: 'deployment:anthropic',
    auth_header: 'x-api-key',
    effort: 'low',
    prices,
  };

  const models = modelsConfigSchema.parse({
    profiles: {
      'chat-direct': { ...profile, model: 'claude-test-1' },
      'worker-direct': { ...profile, model: 'claude-test-worker' },
    },
    roles: { conversation: 'chat-direct', worker: 'worker-direct' },
    limits: { workerRun: {} },
  });

  const worker = await startWorkerTool({
    models,
    credentials: await createTestCredentials({
      model_credentials: { anthropic: 'not-a-real-key' },
    }),
    sandboxes: host.sandboxes,
    images: { conversation: 'nixie-conversation-0123456789ab' },
    log: host.context.log,
    definitions: host.context.definitions,
    clock: host.context.clock,
    logger: () => {},
    readTools: () => ({ startRun: (options) => host.endpoint.startRun(options) }),
  });

  ctx.stack.defer(() => worker.stop());

  const workerTool = worker.buildTool({
    memoryTools: { read: ['memory.recall'], write: ['memory.remember'] },
    conversationTools: ['forget.message'],
    models: [],
  });

  host.guest.addKindReplies(
    'worker',
    { toolUse: { name: 'web.fetch', input: { url: 'https://pages.test/files/17' } } },
    { text: 'The page is 17 characters long.' },
  );

  const outcome = await workerTool.run(
    {
      callID: 'call-1',
      tool: 'worker.run',
      input: { question: 'Read the page.', tools: ['web.fetch'] },
      toolUseID: null,
    },
    buildMockToolContext({
      callSequence: 1,
      run: {
        thread: 'task-1',
        logThread: 'task-1',
        tools: ['web.fetch'],
        stepRunID: 'step-a',
        session: {
          key: 'session-1',
          invalidatedThrough: 0,
          step: {
            signal: new AbortController().signal,
            interrupt: new AbortController().signal,
            readLeftDollars: () => 1,
            onSpend: () => {},
          },
        },
      },
    }),
  );

  const fetchRecords = await ctx.readSandboxRecords();

  expect(outcome).toMatchObject({
    status: 'ok',
    result: { answer: 'The page is 17 characters long.' },
  });

  expect(host.toolResults.map((result) => result.name)).toStrictEqual(['web.fetch']);
  expect(host.toolResults[0]?.result).toContain('x'.repeat(17));

  expect(
    fetchRecords
      .filter((record) => record.kind === 'sandbox.created')
      .map((record) => sandboxCreatedCodec.decode(record.payload).spec.kind),
  ).toStrictEqual(['fetch']);
});

test('it sends a declared fetch with a limit of 3 redirects', async () => {
  const ctx = await setupTest();

  const received: string[] = [];

  const adapter = buildStubSandboxAdapter(
    makeStubFetcher(
      (request) => ({
        kind: 'body',
        url: request.url,
        status: 200,
        contentType: 'text/plain',
        text: 'ok',
        isTruncated: false,
        retryAfterMs: null,
        isGated: false,
      }),
      { received },
    ),
  );

  const webFetch = startWebFetch({
    adapter,
    image: 'fetch',
    argv: ['bun', '/app/fetch.js'],
    deniedRanges: [],
    log: ctx.log,
    findSecret: () => null,
    isOwnerTyped: () => Promise.resolve(false),
    logger: () => {},
    isDeviceFetchOn: true,
  });

  ctx.stack.defer(() => webFetch.stop());

  await webFetch.deviceFetch?.readBody('https://tides.test/today');

  const [frame] = received;

  invariant(frame !== undefined, 'the fetcher read the request');

  expect(decodeFetchRequest(new TextEncoder().encode(frame)).limits.redirects).toBe(3);
});

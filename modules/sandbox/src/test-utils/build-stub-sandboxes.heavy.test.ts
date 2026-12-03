import { expect, test } from 'bun:test';
import { buildMockSandboxSpec } from '@heynixie/sandbox/test-utils';
import {
  decodeTurnFrame,
  encodeHostFrame,
  guestFrameSchema,
  harnessCapabilities,
} from '@heynixie/wire/guest';
import { buildMockSummarizeFrame } from '@heynixie/wire/test-utils';
import { buildStubSandboxes } from './build-stub-sandboxes';

function setupTest() {
  return { stub: buildStubSandboxes() };
}

test('it answers a turn frame with the script frames, then exits', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));
  const stream = await sandbox.spawn({ argv: ['guest'], maxMessageBytes: 1024 });

  ctx.stub.setGuestScript((turn) => [{ type: 'read', uuids: [turn.input[0]?.uuid ?? ''] }]);

  await stream.send(
    encodeHostFrame(harnessCapabilities['agent-sdk'], {
      type: 'turn',
      profile: {
        harness: 'agent-sdk',
        model: 'model-a',
        baseURL: 'https://api.anthropic.com',
        effort: 'low',
        authHeader: 'x-api-key',
        contextTokens: null,
        cacheTTL: '5m',
        requestRewrite: null,
      },
      tools: { url: 'http://127.0.0.1:8901', token: 'run-token' },
      resume: null,
      systemPrompt: 'You are nixie.',
      limits: { modelCalls: null, toolCallWaitMs: null },
      input: [{ uuid: '6e697869-0000-8000-8000-000000000002', text: 'Hi.' }],
    }),
  );

  const messages = await Array.fromAsync(stream.messages);
  const exit = await stream.exit;

  expect(messages.map((message) => decodeTurnFrame(guestFrameSchema, message))).toStrictEqual([
    { type: 'read', uuids: ['6e697869-0000-8000-8000-000000000002'] },
  ]);

  expect(exit).toMatchObject({ code: 0, signal: null });
});

test('it answers a purge frame as purged, records the sandbox, then exits', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));
  const stream = await sandbox.spawn({ argv: ['guest'], maxMessageBytes: 1024 });

  await stream.send(encodeHostFrame(harnessCapabilities['agent-sdk'], { type: 'purge' }));

  const messages = await Array.fromAsync(stream.messages);
  const exit = await stream.exit;

  expect(messages.map((message) => decodeTurnFrame(guestFrameSchema, message))).toStrictEqual([
    { type: 'purged' },
  ]);

  expect(exit).toMatchObject({ code: 0, signal: null });
  expect(ctx.stub.purged).toStrictEqual([sandbox.id]);
});

test('it answers a purge frame with the frames a test sets', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  ctx.stub.setPurgeAnswer([{ type: 'failed', reason: 'error', detail: 'the disk is read-only' }]);

  const stream = await sandbox.spawn({ argv: ['guest'], maxMessageBytes: 1024 });

  await stream.send(encodeHostFrame(harnessCapabilities['agent-sdk'], { type: 'purge' }));

  const messages = await Array.fromAsync(stream.messages);

  expect(messages.map((message) => decodeTurnFrame(guestFrameSchema, message))).toStrictEqual([
    { type: 'failed', reason: 'error', detail: 'the disk is read-only' },
  ]);
});

test('it answers a summarize frame with a summary at a new chain entry, records the frame, then exits', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));
  const stream = await sandbox.spawn({ argv: ['guest'], maxMessageBytes: 1024 });

  const frame = buildMockSummarizeFrame();

  await stream.send(encodeHostFrame(harnessCapabilities['agent-sdk'], frame));

  const messages = await Array.fromAsync(stream.messages);
  const exit = await stream.exit;

  expect(messages.map((message) => decodeTurnFrame(guestFrameSchema, message))).toStrictEqual([
    {
      type: 'summarized',
      boundary: {
        harness: 'agent-sdk',
        sessionID: expect.toBeString(),
        messageID: expect.toBeString(),
      },
      text: 'Open threads: none.',
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
    },
  ]);

  expect(exit).toMatchObject({ code: 0, signal: null });
  expect(ctx.stub.summaries).toStrictEqual([frame]);
});

test('it answers a summarize frame with the script a test sets', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec({ kind: 'conversation' }));

  ctx.stub.setSummaryScript((frame) => [
    { type: 'failed', reason: 'error', detail: `no summary at ${frame.resume.messageID}` },
  ]);

  const stream = await sandbox.spawn({ argv: ['guest'], maxMessageBytes: 1024 });

  await stream.send(
    encodeHostFrame(
      harnessCapabilities['agent-sdk'],
      buildMockSummarizeFrame({
        resume: {
          harness: 'agent-sdk',
          sessionID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d001',
          messageID: '7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
        },
      }),
    ),
  );

  const messages = await Array.fromAsync(stream.messages);

  expect(messages.map((message) => decodeTurnFrame(guestFrameSchema, message))).toStrictEqual([
    {
      type: 'failed',
      reason: 'error',
      detail: 'no summary at 7d3c1a52-8a3c-4b46-9a4e-1c51f0f6d002',
    },
  ]);
});

test('it lists a sandbox by its owner until it is destroyed', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(
    buildMockSandboxSpec({ kind: 'conversation', owner: 'conversation' }),
  );

  const listed = await ctx.stub.adapter.list('conversation');

  await sandbox.destroy();

  const after = await ctx.stub.adapter.list('conversation');

  expect(listed).toStrictEqual([sandbox]);
  expect(after).toStrictEqual([]);
  expect(ctx.stub.destroyed).toStrictEqual([sandbox.id]);
});

test('it keeps the files that a caller copies in, lists them, moves one and reads it back', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec());

  await sandbox.copyIn([
    { path: '/home/nixie/dir/a.txt', content: new TextEncoder().encode('tide') },
  ]);

  await sandbox.applyMove('/home/nixie/dir/a.txt', '/home/nixie/dir/b.txt');

  const paths = await sandbox.readFilePaths('/home/nixie', { maxDepth: 2 });
  const files = await sandbox.copyOut(['/home/nixie/dir/b.txt']);

  expect(paths).toStrictEqual(['dir/b.txt']);

  expect(files).toStrictEqual([
    { path: '/home/nixie/dir/b.txt', content: new TextEncoder().encode('tide') },
  ]);
});

test('it refuses every file call once the sandbox is destroyed', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec());

  await sandbox.destroy();

  const refused = await Promise.allSettled([
    sandbox.resolveHome({ HOME: '/home/nixie' }),
    sandbox.readFilePaths('/home/nixie'),
    sandbox.applyMove('/home/nixie/a', '/home/nixie/b'),
  ]);

  const reason = new Error(`the stub sandbox ${sandbox.id} is destroyed`);

  expect(refused).toStrictEqual([
    { status: 'rejected', reason },
    { status: 'rejected', reason },
    { status: 'rejected', reason },
  ]);
});

test('it records each secret it is given', async () => {
  const ctx = setupTest();

  const secret = {
    name: 'model-chat-1',
    value: 'not-a-real-key',
    host: 'api.anthropic.com',
    header: 'x-api-key',
  } as const;

  await ctx.stub.adapter.addSecret(secret);

  expect(ctx.stub.secrets).toStrictEqual([secret]);
});

test('it reads no memory kill count from a stub sandbox', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.stub.adapter.create(buildMockSandboxSpec());

  expect(sandbox.readMemoryKills()).resolves.toStrictEqual({ kind: 'unsupported' });
});

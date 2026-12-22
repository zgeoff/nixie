import { expect, test } from 'bun:test';
import { buildMockSandboxSpec } from '@heynixie/sandbox/test-utils';
import { buildStubSandboxes } from './build-stub-sandboxes';

function setupTest() {
  return { stub: buildStubSandboxes() };
}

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

  await expect(sandbox.readMemoryKills()).resolves.toStrictEqual({ kind: 'unsupported' });
});

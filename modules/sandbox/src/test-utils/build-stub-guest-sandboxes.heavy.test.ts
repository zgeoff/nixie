import { expect, test } from 'bun:test';
import { memoryKillsPath } from '../process/memory-kills-path';
import { buildMockSandboxSpec } from './build-mock-sandbox-spec';
import { buildStubGuestSandboxes } from './build-stub-guest-sandboxes';
import { setupTestRecorder } from './setup-test-recorder';
import { writeMemoryKills } from './write-memory-kills';

async function setupTest() {
  const recorder = await setupTestRecorder();

  const stub = buildStubGuestSandboxes({
    recorder: recorder.recorder,
    countTokens: (text) => Math.ceil(text.length / 4),
  });

  const spec = buildMockSandboxSpec({ kind: 'conversation', owner: 'conversation' });

  return { recorder, stub, spec };
}

test('it reads no kills from a sandbox whose disk holds no count', async () => {
  const ctx = await setupTest();
  const sandbox = await ctx.stub.adapter.create(ctx.spec);

  await expect(sandbox.readMemoryKills()).resolves.toStrictEqual({ kind: 'count', kills: 0 });
});

test('it reads the count that writeMemoryKills copied into the sandbox', async () => {
  const ctx = await setupTest();
  const sandbox = await ctx.stub.adapter.create(ctx.spec);

  await writeMemoryKills(sandbox, 3);

  await expect(sandbox.readMemoryKills()).resolves.toStrictEqual({ kind: 'count', kills: 3 });
});

test('it fails the read of a count that is not a whole number', async () => {
  const ctx = await setupTest();
  const sandbox = await ctx.stub.adapter.create(ctx.spec);

  await sandbox.copyIn([{ path: memoryKillsPath, content: new TextEncoder().encode('many') }]);

  await expect(sandbox.readMemoryKills()).resolves.toStrictEqual({ kind: 'failed' });
});

test('it fails the read of a destroyed sandbox', async () => {
  const ctx = await setupTest();
  const sandbox = await ctx.stub.adapter.create(ctx.spec);

  await sandbox.destroy();

  await expect(sandbox.readMemoryKills()).resolves.toStrictEqual({ kind: 'failed' });
});

test('it fails the read of an aborted signal', async () => {
  const ctx = await setupTest();
  const sandbox = await ctx.stub.adapter.create(ctx.spec);

  await expect(sandbox.readMemoryKills(AbortSignal.abort())).resolves.toStrictEqual({
    kind: 'failed',
  });
});

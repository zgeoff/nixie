import { expect, test } from 'bun:test';
import { bindHarness } from '@heynixie/models';
import { buildMockLoopProfile, buildMockModelProfile } from '@heynixie/models/test-utils';
import { buildMockSandboxSpec, buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { runGuestPurge } from './run-guest-purge';

function setupTest() {
  return { sandboxes: buildStubSandboxes(), harness: bindHarness(buildMockModelProfile()) };
}

test('it completes once the guest reports its session state gone', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.sandboxes.adapter.create(
    buildMockSandboxSpec({ kind: 'conversation' }),
  );

  await runGuestPurge({ harness: ctx.harness, sandbox, command: { argv: ['guest'], env: {} } });

  expect(ctx.sandboxes.purged).toStrictEqual([sandbox.id]);
});

test('it starts no guest in the sandbox of a harness record with roles, whose guest keeps no session state', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.sandboxes.adapter.create(
    buildMockSandboxSpec({ kind: 'conversation' }),
  );

  await runGuestPurge({
    harness: bindHarness(buildMockLoopProfile()),
    sandbox,
    command: { argv: ['guest'], env: {} },
  });

  expect(ctx.sandboxes.purged).toStrictEqual([]);
});

test('it fails with the guest failure when the guest exits without removing its session state', async () => {
  const ctx = setupTest();

  const sandbox = await ctx.sandboxes.adapter.create(
    buildMockSandboxSpec({ kind: 'conversation' }),
  );

  ctx.sandboxes.setPurgeAnswer([
    { type: 'failed', reason: 'error', detail: 'the session state is still on disk' },
  ]);

  expect(
    runGuestPurge({ harness: ctx.harness, sandbox, command: { argv: ['guest'], env: {} } }),
  ).rejects.toThrow(
    `the ${ctx.harness.guest.package} guest did not remove its session state: the session state is still on disk`,
  );
});

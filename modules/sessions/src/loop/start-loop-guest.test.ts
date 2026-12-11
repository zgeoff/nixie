import { expect, onTestFinished, test } from 'bun:test';
import type { SpawnSpec } from '@heynixie/sandbox';
import { buildMockSandboxSpec, buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { buildGuestCommand } from '../task/build-guest-command';
import { startLoopGuest } from './start-loop-guest';

async function setupTest() {
  const sandbox = await buildStubSandboxes().adapter.create(buildMockSandboxSpec());

  // the stub sandbox answers in memory, and starts no process
  const startInStub = sandbox.spawn;
  const spawned: SpawnSpec[] = [];

  return {
    spawned,
    sandbox: {
      spawn: (spec: SpawnSpec) => {
        spawned.push(spec);

        return startInStub(spec);
      },
    },
  };
}

test('it starts the loop image with Bun told to install nothing and read no .env file', async () => {
  const ctx = await setupTest();

  const command = buildGuestCommand(
    { id: 'imp' },
    { package: 'loop', entries: { turn: 'main', check: 'main' } },
  );

  const guest = await startLoopGuest(ctx.sandbox, command);

  onTestFinished(() => guest.stop());

  expect(ctx.spawned.map((spec) => spec.argv.slice(-4))).toStrictEqual([
    ['bun', '--no-env-file', '--no-install', '/app/loop/main.js'],
  ]);
});

test.each([
  {
    source: 'checkout',
    argv: ['/usr/bin/bun', '/repo/guests/loop/src/main.ts'],
    expected: ['/usr/bin/bun', '--no-env-file', '/repo/guests/loop/src/main.ts'],
  },
  {
    source: 'test bundle',
    argv: ['/usr/bin/bun', '/tmp/loop-bundle/main.js'],
    expected: ['/usr/bin/bun', '--no-env-file', '/tmp/loop-bundle/main.js'],
  },
])('it starts the guest from the $source with Bun told to read no .env file', async (row) => {
  const ctx = await setupTest();
  const guest = await startLoopGuest(ctx.sandbox, { argv: row.argv, env: {} });

  onTestFinished(() => guest.stop());

  expect(ctx.spawned.map((spec) => spec.argv.slice(-3))).toStrictEqual([[...row.expected]]);
});

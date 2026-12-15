import { expect, test } from 'bun:test';
import type { SpawnSpec } from '@heynixie/sandbox';
import { buildMockSandboxSpec, buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { startLoopGuest } from '@heynixie/sessions/runner';
import { buildScriptedLoopGuest } from '@heynixie/sessions/test-utils';
import { buildTestModelsConfig } from '../test-utils/build-test-models-config';
import { buildLoopSettings } from './build-loop-settings';

function setupTest() {
  return {
    config: {
      models: buildTestModelsConfig({ modelURL: 'https://models.example.test' }),
      erasure: { stuckAfterMs: 300_000, expireAfterMs: 86_400_000 },
    },
    sandboxes: buildStubSandboxes(),
  };
}

test('it starts the loop guest in the sandbox, with the limits of the config, when no harness scripts one', () => {
  const ctx = setupTest();
  const settings = buildLoopSettings(ctx.config, undefined, true);

  expect(settings).toStrictEqual({
    startGuest: startLoopGuest,
    conversationClockEnabled: false,
    canSetReminder: true,
    unansweredLimit: ctx.config.models.limits.unansweredRequests,
    expireAfterMs: 86_400_000,
  });
});

test('it starts the scripted guest of a test build whose crash harness scripts one', () => {
  const ctx = setupTest();
  const loopGuest = buildScriptedLoopGuest([]);
  const settings = buildLoopSettings(ctx.config, { loopGuest, loopGuestArgv: null }, false);

  expect(settings.startGuest).toBe(loopGuest.startGuest);
});

test("it starts the guest's bundle in the sandbox in place of its source when the crash harness names the bundle", async () => {
  const ctx = setupTest();

  const sandbox = await ctx.sandboxes.adapter.create(buildMockSandboxSpec());

  // the stub sandbox answers in memory, and starts no process
  const startInStub = sandbox.spawn;
  const spawned: SpawnSpec[] = [];

  const settings = buildLoopSettings(
    ctx.config,
    {
      loopGuest: null,
      loopGuestArgv: ['/usr/bin/bun', '/tmp/loop-bundle/main.js'],
    },
    false,
  );

  const guest = await settings.startGuest(
    {
      ...sandbox,
      spawn: (spec) => {
        spawned.push(spec);

        return startInStub(spec);
      },
    },
    { argv: ['/usr/bin/bun', '/repo/guests/loop/src/main.ts'], env: {} },
  );

  await guest.stop();

  expect(spawned.map((spec) => spec.argv.slice(-3))).toStrictEqual([
    ['/usr/bin/bun', '--no-env-file', '/tmp/loop-bundle/main.js'],
  ]);
});

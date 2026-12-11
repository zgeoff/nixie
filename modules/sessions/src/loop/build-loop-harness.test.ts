import { expect, test } from 'bun:test';
import { bindHarness } from '@heynixie/models';
import { buildMockLoopProfile, buildMockModelProfile } from '@heynixie/models/test-utils';
import type { LoopSettings } from '../types';
import type { AbandonedSandboxes } from '../utils/create-abandoned-sandboxes';
import { buildLoopHarness } from './build-loop-harness';

function setupTest() {
  const settings: LoopSettings = {
    startGuest: () => Promise.reject(new Error('no guest in this test')),
    unansweredLimit: 3,
    expireAfterMs: 86_400_000,
  };

  const abandoned: AbandonedSandboxes = {
    remove: () => {},
    isAbandoned: () => false,
  };

  return { settings, abandoned };
}

test('it gives the loop step its settings and the abandoned sandboxes on a harness record with roles', () => {
  const ctx = setupTest();
  const harness = bindHarness(buildMockLoopProfile());
  const loop = buildLoopHarness(harness, { loop: ctx.settings }, ctx.abandoned);

  expect(loop).toStrictEqual({
    ...ctx.settings,
    removeSandbox: ctx.abandoned.remove,
    isSandboxAbandoned: ctx.abandoned.isAbandoned,
  });
});

test('it gives no loop step on a harness record with no roles, whatever the settings', () => {
  const ctx = setupTest();
  const harness = bindHarness(buildMockModelProfile());
  const loop = buildLoopHarness(harness, { loop: ctx.settings }, ctx.abandoned);

  expect(loop).toBeUndefined();
});

test('it throws on a harness record with roles whose runner has no loop settings', () => {
  const ctx = setupTest();
  const harness = bindHarness(buildMockLoopProfile());

  expect(() => buildLoopHarness(harness, {}, ctx.abandoned)).toThrow(
    'the loop harness runs the loop step, which needs its settings',
  );
});

import { expect, test } from 'bun:test';
import { buildMockLoopProfile } from '@heynixie/models/test-utils';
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

test('it gives the loop step its settings, the profile image limit and the abandoned sandboxes', () => {
  const ctx = setupTest();
  const profile = buildMockLoopProfile({ images: { count: 20, bytes: 4_194_304 } });
  const loop = buildLoopHarness(profile, { loop: ctx.settings }, ctx.abandoned);

  expect(loop).toStrictEqual({
    ...ctx.settings,
    images: { count: 20, bytes: 4_194_304 },
    removeSandbox: ctx.abandoned.remove,
    isSandboxAbandoned: ctx.abandoned.isAbandoned,
  });
});

test('it throws on a harness record with roles whose runner has no loop settings', () => {
  const ctx = setupTest();
  const profile = buildMockLoopProfile();

  expect(() => buildLoopHarness(profile, {}, ctx.abandoned)).toThrow(
    'the loop harness runs the loop step, which needs its settings',
  );
});

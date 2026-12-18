import { expect, test } from 'bun:test';
import { allowAll } from '../authoring/allow-all.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { buildStall } from '../test-utils/build-stall.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { AnyFeature } from '../types.ts';

async function setupTest() {
  // The features connected now, which a test changes as it goes.
  const connected: AnyFeature[] = [];

  const testHost = await startTestHost({
    features: [buildStall('kiosk', ['greet'])],
    connected: () => connected,
    policy: allowAll,
  });

  return {
    connected,
    testHost,
    capability: testHost.host.capabilityAllExcept({ id: 'owner', label: '' }, []),
  };
}

test('it offers what a connected feature can do from the moment it comes until it goes', async () => {
  const ctx = await setupTest();

  const names = () =>
    ctx.capability
      .list()
      .flatMap((entry) => (entry.operation.startsWith('kernel.') ? [] : [entry.operation]));

  const before = names();

  ctx.connected.push(buildStall('stall', ['wave', 'nodYes']));

  const during = names();

  const acted = await ctx.capability.actUnchecked('stall.wave', {});

  const effects = ctx.testHost.host.effects().get('stall.wave');

  ctx.connected.length = 0;

  const gone = await ctx.capability.actUnchecked('stall.wave', {});

  expect({ before, during, acted: acted.kind, effects, after: names(), gone }).toStrictEqual({
    before: ['kiosk.greet'],
    during: ['kiosk.greet', 'stall.wave', 'stall.nodYes'],
    acted: 'done',
    effects: ['stall.wave'],
    after: ['kiosk.greet'],
    gone: { kind: 'unreachable', operation: 'stall.wave' },
  });
});

test.each([
  ['a feature', 'kiosk', 'kiosk is already the name of a part of nixie'],
  ['the kernel', 'kernel', 'kernel is already the name of a part of nixie'],
  ['another connected one', 'stall', 'another connected feature is named stall'],
  [
    'nobody, and can not be a name',
    'My Stall',
    'its name must be up to 32 lowercase letters and digits, starting with a letter',
  ],
])(
  'it leaves out a connected feature with the name of %s, and says why',
  async (_case, name, why) => {
    const ctx = await setupTest();

    ctx.connected.push(buildStall('stall', ['wave']), buildStall(name, ['bow']));

    const health = await ctx.testHost.host.readHealth();

    expect({
      failing: health.failing.map((entry) => [entry.worker, entry.reason]),
      hasBow: ctx.capability.list().some((entry) => entry.operation.endsWith('.bow')),
    }).toStrictEqual({ failing: [[name, why]], hasBow: false });
  },
);

test('it leaves out a connected feature that has more than operations', async () => {
  const ctx = await setupTest();

  const kit = defineFeature<object>()({ name: 'stall', subjects: { bell: {} }, migrations: [] });

  ctx.connected.push(kit.feature({ operations: {} }));

  const health = await ctx.testHost.host.readHealth();

  expect(health.failing.map((entry) => entry.reason)).toStrictEqual([
    'it may have only operations, because whatever else a feature has is set up as nixie starts',
  ]);
});

test('it leaves out an operation whose tool name one of nixie’s own has', async () => {
  const ctx = await setupTest();

  ctx.connected.push(buildStall('stall', ['wave'], 'Kiosk_greet'));

  expect(ctx.capability.list().map((entry) => entry.operation)).not.toContain('stall.wave');
});

test('it lets nothing act under the row itself', async () => {
  const ctx = await setupTest();
  const acted = await ctx.capability.actUnchecked('connected.*', {});

  expect(acted).toStrictEqual({ kind: 'unreachable', operation: 'connected.*' });
});

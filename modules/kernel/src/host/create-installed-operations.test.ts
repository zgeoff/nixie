import { expect, test } from 'bun:test';
import { allowAll } from '../authoring/allow-all.ts';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { buildStall } from '../test-utils/build-stall.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { AnyFeature } from '../types.ts';

async function setupTest() {
  // The features brought now, which a test changes as it goes.
  const brought: AnyFeature[] = [];
  const kit = defineFeature<object>()({ name: 'market', subjects: {}, migrations: [] });
  const market = kit.feature({ operations: {}, features: () => brought, usableBy: ['you'] });

  const testHost = await startTestHost({
    features: [buildStall('kiosk', ['greet']), market],
    policy: allowAll,
  });

  return {
    brought,
    testHost,
    capability: testHost.host.capabilityAllExcept({ id: 'owner', label: '' }, []),
  };
}

test('it offers what a brought feature can do from the moment it comes until it goes', async () => {
  const ctx = await setupTest();

  const names = () =>
    ctx.capability
      .list()
      .flatMap((entry) => (entry.operation.startsWith('kernel.') ? [] : [entry.operation]));

  const before = names();

  ctx.brought.push(buildStall('stall', ['wave', 'nodYes']));

  const during = names();

  const acted = await ctx.capability.actUnchecked('stall.wave', {});

  ctx.brought.length = 0;

  const gone = await ctx.capability.actUnchecked('stall.wave', {});

  expect({ before, during, acted: acted.kind, after: names(), gone }).toStrictEqual({
    before: ['kiosk.greet'],
    during: ['kiosk.greet', 'stall.wave', 'stall.nodYes'],
    acted: 'done',
    after: ['kiosk.greet'],
    gone: { kind: 'unreachable', operation: 'stall.wave' },
  });
});

test.each([
  ['a feature', 'kiosk', 'kiosk is already the name of a part of nixie'],
  ['the kernel', 'kernel', 'kernel is already the name of a part of nixie'],
  ['another brought one', 'stall', 'another brought feature is named stall'],
  [
    'nobody, and can not be a name',
    'My Stall',
    'its name must be up to 32 lowercase letters and digits, starting with a letter',
  ],
])(
  'it leaves out a brought feature with the name of %s, and says why',
  async (_case, name, why) => {
    const ctx = await setupTest();

    ctx.brought.push(buildStall('stall', ['wave']), buildStall(name, ['bow']));

    const health = await ctx.testHost.host.readHealth();

    expect({
      failing: health.failing.map((entry) => [entry.worker, entry.reason]),
      hasBow: ctx.capability.list().some((entry) => entry.operation.endsWith('.bow')),
    }).toStrictEqual({ failing: [[name, why]], hasBow: false });
  },
);

test('it leaves out a brought feature that has more than operations', async () => {
  const ctx = await setupTest();

  const kit = defineFeature<object>()({ name: 'stall', subjects: { bell: {} }, migrations: [] });

  ctx.brought.push(kit.feature({ operations: {} }));

  const health = await ctx.testHost.host.readHealth();

  expect(health.failing.map((entry) => entry.reason)).toStrictEqual([
    'it may have only operations, because whatever else a feature has is set up as nixie starts',
  ]);
});

test('it leaves out a brought feature that brings others', async () => {
  const ctx = await setupTest();

  const kit = defineFeature<object>()({ name: 'stall', subjects: {}, migrations: [] });

  ctx.brought.push(kit.feature({ operations: {}, features: () => [], usableBy: ['you'] }));

  const health = await ctx.testHost.host.readHealth();

  expect(health.failing.map((entry) => entry.reason)).toStrictEqual([
    'a brought feature may not bring others',
  ]);
});

test('it leaves out an operation whose tool name one of nixie’s own has', async () => {
  const ctx = await setupTest();

  ctx.brought.push(buildStall('stall', ['wave'], 'Kiosk_greet'));

  expect(ctx.capability.list().map((entry) => entry.operation)).not.toContain('stall.wave');
});

test('it lets nothing act under the row itself', async () => {
  const ctx = await setupTest();
  const acted = await ctx.capability.actUnchecked('what market brings', {});

  expect(acted).toStrictEqual({ kind: 'unreachable', operation: 'what market brings' });
});

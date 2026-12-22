import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildTestTower } from '../sends/test-utils/build-test-tower.ts';
import type { Belfry } from '../sends/test-utils/build-test-tower.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { ActionResult } from '../types.ts';
import { buildTestShed } from './test-utils/build-test-shed.ts';
import type { ShedOutside } from './test-utils/build-test-shed.ts';

async function setupTest() {
  const outside: ShedOutside = {
    digs: 0,
    dig: () => Promise.resolve('dug'),
    tools: 0,
    counting: () => {},
    pinning: () => {},
    inspected: () => {},
  };

  const belfry: Belfry = { isBellUp: true, basis: 'v1', ring: () => Promise.resolve('dong') };

  const testHost = await startTestHost({
    features: [buildTestShed(outside), buildTestTower(belfry)],
  });

  const record = z.object({ operation: z.string() });
  const page = z.object({ records: z.array(record) });

  return {
    ...testHost,
    outside,
    belfry,
    you: testHost.capability(),
    listOperations: (result: ActionResult) => {
      invariant(result.kind === 'done', `the read ended ${result.kind}`);

      return page.parse(result.value).records.map((found) => found.operation);
    },
    restartWithTitle: () => testHost.restart([buildTestShed(outside, 'title')]),
  };
}

test('it finds what an action under a key became, without acting, and null before any acted', async () => {
  const ctx = await setupTest();
  const before = await ctx.you.findAction('shed.dig', 'thread-1/call-1');
  const acted = await ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });
  const after = await ctx.you.findAction('shed.dig', 'thread-1/call-1');

  expect({ before, after, digs: ctx.outside.digs }).toStrictEqual({
    before: null,
    after: acted,
    digs: 1,
  });
});

test('it finds an action by its key after the input schema renamed the field it took', async () => {
  const ctx = await setupTest();

  const acted = await ctx.you.actByName(
    'shed.label',
    { name: 'Tools' },
    { once: 'thread-1/call-1' },
  );

  const restarted = await ctx.restartWithTitle();
  const found = await restarted.capability().findAction('shed.label', 'thread-1/call-1');

  expect(found).toStrictEqual(acted);
});

test('it waits for an action under the key that still runs, and finds what it became', async () => {
  const ctx = await setupTest();

  const started = Promise.withResolvers<undefined>();
  const dug = Promise.withResolvers<string>();

  ctx.outside.dig = () => {
    started.resolve(undefined);

    return dug.promise;
  };

  const acting = ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

  await started.promise;

  const finding = ctx.you.findAction('shed.dig', 'thread-1/call-1');

  dug.resolve('dug');

  const [acted, found] = await Promise.all([acting, finding]);

  expect(found).toStrictEqual(acted);
});

test('it finds null for an operation outside the capability', async () => {
  const ctx = await setupTest();

  await ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

  const found = await ctx.capability(['shed.count']).findAction('shed.dig', 'thread-1/call-1');

  expect(found).toBeNull();
});

test.each([
  ['shed.dig', true],
  ['kernel.activity', true],
  ['shed.unlock', false],
])('it lists whether nixie keeps the result of %s as %p', async (operation, keepsResult) => {
  const ctx = await setupTest();

  const listing = ctx.you.list().find((entry) => entry.operation === operation);

  expect(listing?.keepsResult).toBe(keepsResult);
});

test('it reads a live view of the kernel again for a repeat under the same key', async () => {
  const ctx = await setupTest();

  const once = 'thread-1/call-1';

  const first = await ctx.you.actByName('kernel.activity', { newestFirst: true }, { once });

  await ctx.you.act('shed.dig', { bed: 'north' });

  const repeat = await ctx.you.actByName('kernel.activity', { newestFirst: true }, { once });

  expect([ctx.listOperations(first), ctx.listOperations(repeat)]).toStrictEqual([
    [],
    ['shed.dig', 'kernel.activity'],
  ]);
});

test('it answers a repeat under a key with what the first became after its operation has gone', async () => {
  const ctx = await setupTest();

  const first = await ctx.you.actByName(
    'bell.ring',
    { tune: 'evensong' },
    { once: 'thread-1/call-1', waitForOutcomeMs: 5000 },
  );

  ctx.belfry.isBellUp = false;

  const repeat = await ctx.you.actByName(
    'bell.ring',
    { tune: 'evensong' },
    { once: 'thread-1/call-1' },
  );

  expect({ first, repeat }).toStrictEqual({
    first: { kind: 'done', actionID: expect.any(String), value: 'dong', sources: [] },
    repeat: first,
  });
});

test('it answers failed at once to a find of the key from inside the action that runs under it', async () => {
  const ctx = await setupTest();

  const inner = Promise.withResolvers<ActionResult | null>();

  ctx.outside.counting = () => {
    inner.resolve(ctx.you.findAction('shed.count', 'thread-1/call-1'));
  };

  const outer = await ctx.you.act('shed.count', {}, { once: 'thread-1/call-1' });

  expect({ outer, inner: await inner.promise }).toStrictEqual({
    outer: { kind: 'done', actionID: expect.any(String), value: 0, sources: [] },
    inner: {
      kind: 'failed',
      actionID: expect.any(String),
      reason:
        'this action repeats a key that is still running in the same call, and an action cannot wait on itself',
    },
  });
});

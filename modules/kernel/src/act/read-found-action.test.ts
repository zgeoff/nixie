import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { defineFeature } from '../feature-kit/define-feature.ts';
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
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'helper', label: 'the helper' },
    ],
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

test('it returns the same result once the worker gains another account', async () => {
  const ctx = await setupTest();

  const worker = (accounts: string[]) =>
    ctx.host.capability({ id: 'helper', label: 'the helper' }, ['shed.dig'], {
      onlyUses: [{ type: 'shed.account', in: accounts }],
    });

  const once = 'thread-1/call-1';
  const input = { bed: 'north' };

  const acted = await worker(['north']).act('shed.dig', input, { once });

  const wider = worker(['north', 'south']);

  const found = await wider.findAction('shed.dig', once);
  const repeat = await wider.act('shed.dig', input, { once });

  expect({ found, repeat, digs: ctx.outside.digs }).toStrictEqual({
    found: acted,
    repeat: acted,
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

  invariant(acted.kind === 'done', acted.kind);

  // The input as it was stored fits the schema no more, so nothing says what the action ran on.
  const { changed: _, ...kept } = acted;

  expect(found).toStrictEqual(kept);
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

test('it finds an action whose operation a release removed, where nothing brings operations', async () => {
  const ctx = await setupTest();

  const kit = defineFeature<object>()({ name: 'shed', subjects: {}, migrations: [] });

  const acted = await ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });
  const restarted = await ctx.restart([kit.feature({ operations: {} })]);

  const you = restarted.capability();

  const found = await you.findAction('shed.dig', 'thread-1/call-1');
  const unknown = await you.findAction('shed.dig', 'thread-1/call-2');
  const repeat = await you.actByName('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

  invariant(acted.kind === 'done', acted.kind);

  // Nothing says any more which fields of its input hold its content, so what it changed is left out.
  const { changed: _, ...kept } = acted;

  expect({ found, unknown, repeat }).toStrictEqual({ found: kept, unknown: null, repeat: kept });
});

test('it gives another actor nothing of an action whose operation has gone', async () => {
  const ctx = await setupTest();

  const kit = defineFeature<object>()({ name: 'shed', subjects: {}, migrations: [] });

  await ctx.you.act('shed.dig', { bed: 'north' }, { once: 'thread-1/call-1' });

  const restarted = await ctx.restart([kit.feature({ operations: {} })]);

  const helper = restarted.host.capability({ id: 'helper', label: 'the helper' }, [], {
    cause: [],
  });

  const found = await helper.findAction('shed.dig', 'thread-1/call-1');

  expect(found).toBeNull();
});

test('it gives another actor nothing when the operation comes back while the look waits', async () => {
  const ctx = await setupTest();

  const started = Promise.withResolvers<undefined>();
  const rung = Promise.withResolvers<string>();

  ctx.belfry.ring = () => {
    started.resolve(undefined);

    return rung.promise;
  };

  const helper = ctx.host.capability({ id: 'helper', label: 'the helper' }, [], { cause: [] });

  const ringing = ctx.you.actByName(
    'bell.ring',
    { tune: 'evensong' },
    { once: 'thread-1/call-1', waitForOutcomeMs: 5000 },
  );

  await started.promise;

  ctx.belfry.isBellUp = false;

  const finding = helper.findAction('bell.ring', 'thread-1/call-1');

  ctx.belfry.isBellUp = true;

  rung.resolve('dong');

  await ringing;

  const found = await finding;

  expect(found).toBeNull();
});

test('it gives no digest of a secret result as the result once its operation has gone', async () => {
  const ctx = await setupTest();

  const kit = defineFeature<object>()({ name: 'shed', subjects: {}, migrations: [] });

  await ctx.you.actByName('shed.unlock', {}, { once: 'thread-1/call-1' });

  const restarted = await ctx.restart([kit.feature({ operations: {} })]);
  const found = await restarted.capability().findAction('shed.unlock', 'thread-1/call-1');

  expect(found).toStrictEqual({
    kind: 'failed',
    actionID: expect.any(String),
    reason: 'this ran, and nixie keeps no copy of its secret result',
  });
});

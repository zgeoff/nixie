import { expect, test } from 'bun:test';
import type { PricedRequest } from '@heynixie/agent';
import { defineFeature, done } from '@heynixie/kernel';
import { startTestDistribution } from '@heynixie/test-distribution';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createSpending } from './create-spending.ts';
import { seedSkippedEvent } from './test-utils/seed-skipped-event.ts';
import type { Charge } from './types.ts';

async function setupTest() {
  const user = { zone: 'UTC' };

  const prices = new Map([['fern-4', 0.25]]);

  const createFeatures = () => {
    const spending = createSpending({
      tools: { 'orchard.search': 'Orchard search', 'orchard.draw': 'Drawing' },
      findPrice: (_wired, model) => Promise.resolve(prices.get(model.model) ?? null),
      readZone: () => Promise.resolve(user.zone),
      show: null,
    });

    const search = spending.paidFor('orchard.search');
    const kit = defineFeature<object>()({ name: 'orchard', subjects: {}, migrations: [] });
    const input = z.object({ dollars: z.number().nullable() });

    // A paid search that says that it changes nothing.
    const orchardSearch = kit.operation({
      description: 'Searches the orchard, for a price.',
      input,
      output: z.null(),
      impact: () => ({
        changesData: false,
        undoable: false,
        destinations: [],
        widensAccess: false,
      }),
      describe: () => ({ sentence: 'Search the orchard', fields: [] }),
      apply: async (tx, asked) => {
        await search.charge(tx.wired, { key: tx.action.id, dollars: asked.dollars });

        return done(null);
      },
    });

    return {
      spending,
      search,
      drawing: spending.paidFor('orchard.draw'),
      orchard: kit.feature({ operations: { 'orchard.search': orchardSearch } }),
    };
  };

  const current: { value: ReturnType<typeof createFeatures> | null } = { value: null };

  const ctx = await startTestDistribution(
    () => {
      const built = createFeatures();

      current.value = built;

      return { features: [built.spending.feature, built.orchard] as const };
    },
    { startsAt: '2026-11-04T10:00:00Z' },
  );

  const readParts = () => {
    invariant(current.value, 'spending started');

    return current.value;
  };

  const read = () => ctx.owner.act('spending.read', {});

  await read();

  return Object.assign(ctx, {
    user,
    charge: (charge: Charge) =>
      ctx.kernel.host.writePorts((wired) => readParts().search.charge(wired, charge)),
    draw: (charge: Charge) =>
      ctx.kernel.host.writePorts((wired) => readParts().drawing.charge(wired, charge)),
    settle: (key: string, mayBeBilled: boolean, reportedDollars?: number) =>
      ctx.kernel.host.writePorts((wired) =>
        readParts().search.settle(wired, key, mayBeBilled, reportedDollars),
      ),
    record: (end: Partial<PricedRequest>) =>
      ctx.kernel.host.writePorts((wired) =>
        readParts().spending.recordRequest(wired, {
          feature: 'conversation',
          purpose: 'turn',
          threadID: 'thread-1',
          turnID: 'turn-1',
          run: null,
          requestID: 'request-1',
          startedAtMs: 0,
          startedSeq: 1,
          provider: 'openrouter',
          model: 'fern-4',
          error: null,
          usage: { inputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 5 },
          isFree: false,
          ...end,
        }),
      ),
    read,
  });
}

test('it charges the day, the week and the month at once', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: 0.025 });

  const read = await ctx.read();

  expect(read.tools).toStrictEqual([
    {
      tool: 'orchard.search',
      label: 'Orchard search',
      used: { day: 0.025, week: 0.025, month: 0.025 },
      unpriced: { day: 0, week: 0, month: 0 },
    },
    {
      tool: 'orchard.draw',
      label: 'Drawing',
      used: { day: 0, week: 0, month: 0 },
      unpriced: { day: 0, week: 0, month: 0 },
    },
  ]);
});

test('it says how long the day still lasts where you are', async () => {
  const ctx = await setupTest();

  ctx.user.zone = 'Asia/Kathmandu';

  const read = await ctx.read();

  expect({ day: read.day, dayEndsInMs: read.dayEndsInMs }).toStrictEqual({
    day: '2026-11-04',
    dayEndsInMs: 29_700_000,
  });
});

test('it lets a paid read through, whatever the tool has cost so far', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: 90_000 });

  const result = await ctx.owner.attempt('orchard.search', { dollars: 90_000 });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: null,
    sources: [{ type: 'spending.charge', id: expect.any(String) }],
  });
});

test('it charges a paid read', async () => {
  const ctx = await setupTest();

  await ctx.owner.attempt('orchard.search', { dollars: 4 });

  const read = await ctx.read();

  expect(read.tools[0]?.used).toStrictEqual({ day: 4, week: 4, month: 4 });
});

test('it counts a charge of an unknown price apart, in each period it was made in', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: null });

  // Thursday, in the same week and month.
  await ctx.advanceTo(ctx.kernel.clock.now() + 24 * 60 * 60_000);
  await ctx.charge({ key: 'call-2', dollars: 2 });
  await ctx.charge({ key: 'call-3', dollars: null });

  const read = await ctx.read();

  expect(read.tools[0]).toMatchObject({
    used: { day: 2, week: 2, month: 2 },
    unpriced: { day: 1, week: 2, month: 2 },
  });
});

test('it takes a charge of an unknown price back out of the count', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: null });
  await ctx.settle('call-1', false);

  const read = await ctx.read();

  expect(read.tools[0]?.unpriced).toStrictEqual({ day: 0, week: 0, month: 0 });
});

test('it counts a use that is known to cost nothing as priced', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: 0 });

  const read = await ctx.read();

  expect(read.tools[0]).toMatchObject({ used: { day: 0 }, unpriced: { day: 0 } });
});

test('it starts each day, week and month of the user from nothing', async () => {
  const ctx = await setupTest();

  ctx.user.zone = 'Pacific/Auckland';

  // 23:00 on Sunday 8 November there, which is still 10:00 in UTC.
  await ctx.advanceTo(ctx.kernel.clock.now() + 4 * 24 * 60 * 60_000);
  await ctx.charge({ key: 'call-1', dollars: 5 });
  await ctx.advanceTo(ctx.kernel.clock.now() + 60 * 60_000);
  await ctx.charge({ key: 'call-2', dollars: 4 });

  const read = await ctx.read();

  expect({ day: read.day, used: read.tools[0]?.used }).toStrictEqual({
    day: '2026-11-09',
    used: { day: 4, week: 4, month: 9 },
  });
});

test('it charges a key once, so a send that tries again pays once', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: 5 });
  await ctx.charge({ key: 'call-1', dollars: 5 });

  const read = await ctx.read();

  expect(read.tools[0]?.used.day).toBe(5);
});

test('it charges a key of an unknown price once', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: null });
  await ctx.charge({ key: 'call-1', dollars: null });

  const read = await ctx.read();

  expect(read.tools[0]?.unpriced.day).toBe(1);
});

test('it charges the same key of another tool to that tool', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: 1 });
  await ctx.draw({ key: 'call-1', dollars: 3 });

  const read = await ctx.read();

  expect(read.tools.map((tool) => tool.used.day)).toStrictEqual([1, 3]);
});

test('it takes a charge back once, from the day it was made on', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: 3 });
  await ctx.advanceTo(ctx.kernel.clock.now() + 24 * 60 * 60_000);
  await ctx.charge({ key: 'call-2', dollars: 2 });
  await ctx.settle('call-1', false);
  await ctx.settle('call-1', false);

  const read = await ctx.read();

  expect(read.tools[0]?.used).toStrictEqual({ day: 2, week: 2, month: 2 });
});

test('it takes nothing back for a key that charged nothing', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: 3 });
  await ctx.settle('call-2', false);

  const read = await ctx.read();

  expect(read.tools[0]?.used.day).toBe(3);
});

test('it keeps the charge of a call that may have been billed', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: 3 });
  await ctx.settle('call-1', true);

  const read = await ctx.read();

  expect(read.tools[0]?.used.day).toBe(3);
});

test('it charges a key again once its charge was taken back', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: 3 });
  await ctx.settle('call-1', false);
  await ctx.charge({ key: 'call-1', dollars: 2 });

  const read = await ctx.read();

  expect(read.tools[0]?.used.day).toBe(2);
});

test.each([[Number.NaN], [-1], [Number.POSITIVE_INFINITY]])(
  'it throws for %p dollars, which is no amount of money, and charges nothing',
  async (dollars) => {
    const ctx = await setupTest();

    await expect(ctx.charge({ key: 'call-1', dollars })).rejects.toThrow();

    const read = await ctx.read();

    expect(read.tools[0]?.used.day).toBe(0);
  },
);

test('it keeps the totals across a crash', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: 1 });
  await ctx.charge({ key: 'call-2', dollars: null });
  await ctx.crash();

  const read = await ctx.read();

  expect(read.tools[0]).toMatchObject({ used: { day: 1 }, unpriced: { day: 1 } });
});

test('it goes on while it misses a charge, says so, and reads it again at a restart', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: 3 });

  await seedSkippedEvent(ctx.kernel.store, 'charges');

  await ctx.charge({ key: 'call-2', dollars: 1 });
  await ctx.charge({ key: 'call-3', dollars: null });

  const read = await ctx.read();

  await ctx.restart();

  const after = await ctx.read();

  expect({
    issues: read.issues,
    after: { issues: after.issues, day: after.tools[0]?.used.day },
    unpriced: after.tools[0]?.unpriced.day,
  }).toStrictEqual({
    issues: [expect.stringContaining("can't read every charge")],
    after: { issues: [], day: 4 },
    unpriced: 1,
  });
});

test('it refuses a tool that the app has no list entry for, with the names that are', async () => {
  const ctx = await setupTest();

  const listed = await ctx.owner.attempt('spending.list-charges', {
    tool: 'pond.fish',
    period: 'day',
  });

  expect(listed).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'no-tool',
      tool: 'pond.fish',
      tools: ['orchard.search', 'orchard.draw'],
    },
  });
});

test('it lists the charges of the period that runs now, oldest first', async () => {
  const ctx = await setupTest();

  const startMs = ctx.kernel.clock.now();

  await ctx.charge({ key: 'yesterday', dollars: 1 });
  await ctx.advanceTo(ctx.kernel.clock.now() + 24 * 60 * 60_000);
  await ctx.charge({ key: 'call-1', dollars: 1 });
  await ctx.charge({ key: 'call-2', dollars: 0.5 });
  await ctx.charge({ key: 'call-3', dollars: null });
  await ctx.settle('call-1', false);

  const listed = await ctx.owner.attempt('spending.list-charges', {
    tool: 'orchard.search',
    period: 'day',
  });

  const atMs = startMs + 24 * 60 * 60_000;

  expect(listed).toMatchObject({
    kind: 'done',
    value: {
      charges: [
        { key: 'call-1', dollars: 1, atMs, isCredited: true },
        { key: 'call-2', dollars: 0.5, atMs, isCredited: false },
        { key: 'call-3', dollars: null, atMs, isCredited: false },
      ],
      isCut: false,
    },
  });
});

test('it counts what each model cost today and this month', async () => {
  const ctx = await setupTest();

  await ctx.record({});
  await ctx.advanceTo(ctx.kernel.clock.now() + 24 * 60 * 60_000);
  await ctx.record({ purpose: 'compaction' });
  await ctx.record({ purpose: 'ask', provider: 'home' });

  const read = await ctx.read();

  expect(read.models).toStrictEqual([
    {
      provider: 'home',
      model: 'fern-4',
      today: 0.25,
      thisMonth: 0.25,
      unpricedToday: 0,
      unpricedThisMonth: 0,
    },
    {
      provider: 'openrouter',
      model: 'fern-4',
      today: 0.25,
      thisMonth: 0.5,
      unpricedToday: 0,
      unpricedThisMonth: 0,
    },
  ]);
});

test.each([
  ['that ended with no use reported', { usage: null }, 1],
  ['that a restart cut', { usage: null, cutBy: 'restart' }, 1],
  ['whose model has no price', { model: 'moss' }, 1],
  ['that the provider refused', { usage: null, isFree: true, error: 'auth' }, 0],
  ['that the provider refused with a use reported', { model: 'moss', isFree: true }, 0],
] as const)('it counts a request %s', async (_name, end, unpriced) => {
  const ctx = await setupTest();

  await ctx.record(end);

  const read = await ctx.read();

  expect(read.models).toMatchObject([
    { today: 0, thisMonth: 0, unpricedToday: unpriced, unpricedThisMonth: unpriced },
  ]);
});

test('it says that the models may have cost more while it misses a request', async () => {
  const ctx = await setupTest();

  await seedSkippedEvent(ctx.kernel.store, 'requests');

  const read = await ctx.read();

  expect(read.issues).toStrictEqual([expect.stringContaining('may have cost more')]);
});

test.each([null, 0.09])(
  'it replaces a provisional charge of %s with the reported cost once',
  async (dollars) => {
    const ctx = await setupTest();

    await ctx.charge({ key: 'print-1', dollars });
    await ctx.settle('print-1', true, 0.035);
    await ctx.settle('print-1', true, 0.035);

    const read = await ctx.read();

    expect(read.tools[0]).toMatchObject({
      used: { day: 0.035, week: 0.035, month: 0.035 },
      unpriced: { day: 0 },
    });
  },
);

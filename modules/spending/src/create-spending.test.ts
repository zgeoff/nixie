import { expect, test } from 'bun:test';
import type { PricedRequest } from '@heynixie/agent';
import { defineFeature, done, refuse } from '@heynixie/kernel';
import type { WiredRead } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { z } from 'zod';
import { createSpending } from './create-spending.ts';
import { seedSkippedEvent } from './test-utils/seed-skipped-event.ts';
import type { Charge, Rate, Room } from './types.ts';

async function setupTest() {
  const user = { zone: 'UTC', hasZone: true };

  const prices = new Map<string, number | null>([
    ['fern-4', 0.25],
    ['oak', 2_000_000],
  ]);

  const rates = new Map<string, Rate>([['EUR', { dollars: '1.084', date: '2026-11-04' }]]);

  const createFeatures = () => {
    const spending = createSpending({
      allowances: {
        'orchard.search': { label: 'Orchard search', day: 5, month: 50 },
        'orchard.draw': { label: 'Drawing', day: 2 },
      },
      findPrice: (_wired, model) => Promise.resolve(prices.get(model.model) ?? null),
      readZone: () =>
        user.hasZone ? Promise.resolve(user.zone) : Promise.reject(new Error('no zone is known')),
      readRate: (_wired: WiredRead, currency: string) =>
        Promise.resolve(rates.get(currency) ?? null),
    });

    const search = spending.paidFor('orchard.search');
    const orchardInput = z.object({ dollars: z.number() });
    const noRoom = z.literal('no-room');
    const resetsOn = z.string().nullable();
    const orchardRefusal = z.object({ kind: noRoom, resetsOn });
    const kit = defineFeature<object>()({ name: 'orchard', subjects: {}, migrations: [] });

    // A paid feature whose search says that it changes nothing.
    const orchard = kit.feature({
      operations: {
        'orchard.search': kit.operation({
          description: 'Searches the orchard, for a price.',
          input: orchardInput,
          output: z.null(),
          refusal: orchardRefusal,
          describeRefusal: () => 'The search has no room left.',
          impact: () => ({
            changesData: false,
            undoable: false,
            destinations: [],
            widensAccess: false,
          }),
          describe: () => ({ sentence: 'Search the orchard', fields: [] }),
          check: async (input, tx) => {
            const room = await search.readRoom(tx.wired, input.dollars);

            return room.kind === 'room' ? undefined : refuse(room);
          },
          apply: async (tx, input) => {
            const room = await search.charge(tx.wired, {
              key: tx.action.id,
              dollars: input.dollars,
            });

            return room.kind === 'room' ? done(null) : refuse(room);
          },
        }),
      },
    });

    return { spending, orchard };
  };

  const built = createFeatures();

  const testHost = await startTestHost({
    features: [built.spending.feature, built.orchard],
    startMs: Date.parse('2026-11-04T10:00:00Z'),
  });

  const you = testHost.capability();
  const search = built.spending.paidFor('orchard.search');
  const drawing = built.spending.paidFor('orchard.draw');

  return {
    testHost,
    you,
    createFeatures,
    user,
    prices,
    spending: built.spending,
    charge: (charge: Charge): Promise<Room> =>
      testHost.host.writePorts((wired) => search.charge(wired, charge)),
    draw: (charge: Charge): Promise<Room> =>
      testHost.host.writePorts((wired) => drawing.charge(wired, charge)),
    settle: (key: string, mayBeBilled: boolean) =>
      testHost.host.writePorts((wired) => search.settle(wired, key, mayBeBilled)),
    readRoom: (dollars: number) =>
      testHost.host.readPorts((wired) => search.readRoom(wired, dollars)),
    record: (end: Partial<PricedRequest>) =>
      testHost.host.writePorts((wired) =>
        built.spending.recordRequest(wired, {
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
    read: async () => {
      const read = await you.act('spending.read', {});

      if (read.kind !== 'done') {
        throw new Error(`spending.read answered ${read.kind}`);
      }

      return read.value;
    },
  };
}

test('it charges the day, the week and the month at once', async () => {
  const ctx = await setupTest();
  const room = await ctx.charge({ key: 'call-1', dollars: 0.025 });
  const read = await ctx.read();

  expect({ room, tool: read.tools[0] }).toStrictEqual({
    room: { kind: 'room' },
    tool: {
      tool: 'orchard.search',
      label: 'Orchard search',
      allowances: { day: 5, week: null, month: 50 },
      used: { day: 0.025, week: 0.025, month: 0.025 },
      full: null,
    },
  });
});

test('it charges nothing when one of two periods is full', async () => {
  const ctx = await setupTest();

  await ctx.you.act('spending.set-allowance', {
    tool: 'orchard.search',
    period: 'month',
    dollars: 1,
  });

  await ctx.charge({ key: 'call-1', dollars: 0.9 });

  const room = await ctx.charge({ key: 'call-2', dollars: 0.25 });
  const read = await ctx.read();

  expect({ room, used: read.tools[0]?.used }).toStrictEqual({
    room: { kind: 'no-room', period: 'month', resetsOn: '2026-12-01' },
    used: { day: 0.9, week: 0.9, month: 0.9 },
  });
});

test('it never lets two charges at once both take the last of the room', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: 4.5 });

  const rooms = await Promise.all([
    ctx.charge({ key: 'call-2', dollars: 0.4 }),
    ctx.charge({ key: 'call-3', dollars: 0.4 }),
  ]);

  const read = await ctx.read();

  expect({ rooms, day: read.tools[0]?.used.day }).toStrictEqual({
    rooms: [{ kind: 'room' }, { kind: 'no-room', period: 'day', resetsOn: '2026-11-05' }],
    day: 4.9,
  });
});

test('it lets only one of two paid actions at once through, which both had room as they were asked', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: 4.5 });

  const results = await Promise.all([
    ctx.you.act('orchard.search', { dollars: 0.4 }),
    ctx.you.act('orchard.search', { dollars: 0.4 }),
  ]);

  const read = await ctx.read();

  expect({
    kinds: results.map((result) => result.kind).toSorted(),
    day: read.tools[0]?.used.day,
  }).toStrictEqual({ kinds: ['done', 'refused'], day: 4.9 });
});

test('it starts each day, week and month of the user from nothing', async () => {
  const ctx = await setupTest();

  ctx.user.zone = 'Pacific/Auckland';

  // 23:00 on Sunday 8 November there, which is still 10:00 in UTC.
  ctx.testHost.clock.advance(4 * 24 * 60 * 60_000);

  await ctx.charge({ key: 'call-1', dollars: 5 });

  const before = await ctx.charge({ key: 'call-2', dollars: 5 });

  ctx.testHost.clock.advance(60 * 60_000);

  const after = await ctx.charge({ key: 'call-2', dollars: 4 });
  const read = await ctx.read();

  expect({ before, after, day: read.day, used: read.tools[0]?.used }).toStrictEqual({
    before: { kind: 'no-room', period: 'day', resetsOn: '2026-11-09' },
    after: { kind: 'room' },
    day: '2026-11-09',
    used: { day: 4, week: 4, month: 9 },
  });
});

test.each([
  ['is not known', { hasZone: false, zone: 'UTC' }],
  ['is no zone', { hasZone: true, zone: 'Orchard/Gate' }],
])('it counts the date in UTC when the zone %s', async (_name, zone) => {
  const ctx = await setupTest();

  Object.assign(ctx.user, zone);

  await ctx.charge({ key: 'call-1', dollars: 5 });

  const room = await ctx.charge({ key: 'call-2', dollars: 0.01 });

  expect(room).toStrictEqual({ kind: 'no-room', period: 'day', resetsOn: '2026-11-05' });
});

test('it holds the day a tool used when the date goes back', async () => {
  const ctx = await setupTest();

  ctx.user.zone = 'Pacific/Kiritimati';

  await ctx.charge({ key: 'call-1', dollars: 5 });

  ctx.user.zone = 'Pacific/Honolulu';

  const room = await ctx.charge({ key: 'call-2', dollars: 0.01 });
  const read = await ctx.read();

  expect({ room, used: read.tools[0]?.used.day }).toStrictEqual({
    room: { kind: 'no-room', period: 'day', resetsOn: '2026-11-06' },
    used: 5,
  });
});

test('it charges a key once, so a send that tries again pays once, even at a full allowance', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: 5 });

  const room = await ctx.charge({ key: 'call-1', dollars: 5 });
  const read = await ctx.read();

  expect({ room, day: read.tools[0]?.used.day }).toStrictEqual({ room: { kind: 'room' }, day: 5 });
});

test('it charges the same key of another tool to that tool', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: 1 });

  const room = await ctx.draw({ key: 'call-1', dollars: 3 });

  expect(room).toStrictEqual({ kind: 'no-room', period: 'day', resetsOn: null });
});

test('it gives a charge back once, to the day it was made on', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: 3 });

  ctx.testHost.clock.advance(24 * 60 * 60_000);

  await ctx.charge({ key: 'call-2', dollars: 2 });
  await ctx.settle('call-1', false);
  await ctx.settle('call-1', false);

  const read = await ctx.read();

  expect(read.tools[0]?.used).toStrictEqual({ day: 2, week: 2, month: 2 });
});

test('it keeps the charge of a call that may have been billed', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: 3 });
  await ctx.settle('call-1', true);

  const read = await ctx.read();

  expect(read.tools[0]?.used.day).toBe(3);
});

test('it charges a key again once its charge was given back, and then needs room', async () => {
  const ctx = await setupTest();

  await ctx.charge({ key: 'call-1', dollars: 3 });
  await ctx.settle('call-1', false);

  const again = await ctx.charge({ key: 'call-1', dollars: 3 });

  await ctx.settle('call-1', false);
  await ctx.charge({ key: 'call-2', dollars: 3 });

  const full = await ctx.charge({ key: 'call-1', dollars: 3 });
  const read = await ctx.read();

  expect({ again, full, day: read.tools[0]?.used.day }).toStrictEqual({
    again: { kind: 'room' },
    full: { kind: 'no-room', period: 'day', resetsOn: '2026-11-05' },
    day: 3,
  });
});

test.each([[Number.NaN], [0], [-1], [Number.POSITIVE_INFINITY]])(
  'it charges nothing for %p dollars, and throws',
  async (dollars) => {
    const ctx = await setupTest();

    await expect(ctx.charge({ key: 'call-1', dollars })).rejects.toThrow();

    const read = await ctx.read();

    expect(read.tools[0]?.used.day).toBe(0);
  },
);

test('it stops a paid read at its allowance, and lets it go once the user raises it', async () => {
  const ctx = await setupTest();
  const first = await ctx.you.act('orchard.search', { dollars: 5 });
  const stopped = await ctx.you.act('orchard.search', { dollars: 1 });

  await ctx.you.act('spending.set-allowance', {
    tool: 'orchard.search',
    period: 'day',
    dollars: 6,
  });

  const raised = await ctx.you.act('orchard.search', { dollars: 1 });

  expect([first.kind, stopped, raised.kind]).toStrictEqual([
    'done',
    expect.objectContaining({
      kind: 'refused',
      refusal: { kind: 'no-room', resetsOn: '2026-11-05' },
    }),
    'done',
  ]);
});

test('it holds no limit where the user set none', async () => {
  const ctx = await setupTest();

  for (const period of ['day', 'month'] as const) {
    await ctx.you.act('spending.set-allowance', { tool: 'orchard.search', period, dollars: null });
  }

  const room = await ctx.readRoom(900);

  expect(room).toStrictEqual({ kind: 'room' });
});

test('it keeps the totals and the allowances across a crash', async () => {
  const ctx = await setupTest();

  await ctx.you.act('spending.set-allowance', {
    tool: 'orchard.search',
    period: 'day',
    dollars: 1,
  });

  await ctx.charge({ key: 'call-1', dollars: 1 });

  const next = ctx.createFeatures();

  const host = await ctx.testHost.crash([next.spending.feature, next.orchard]);

  const room = await host.host.writePorts((wired) =>
    next.spending.paidFor('orchard.search').charge(wired, { key: 'call-2', dollars: 0.01 }),
  );

  expect(room).toStrictEqual({ kind: 'no-room', period: 'day', resetsOn: '2026-11-05' });
});

test("it charges nothing while the user's allowances can't be read, and says so", async () => {
  const ctx = await setupTest();

  await ctx.you.act('spending.set-allowance', {
    tool: 'orchard.search',
    period: 'day',
    dollars: 0,
  });

  await ctx.testHost.write(ctx.spending.feature, async (tx) => {
    await tx.append({
      kind: 'spending.settings-changed',
      subject: tx.newSubject('spending.settings'),
      clear: { settings: { version: 2, keys: ['allowances'] } },
      payload: { values: { allowances: 'a lot' } },
    });
  });

  const room = await ctx.charge({ key: 'call-1', dollars: 0.01 });
  const read = await ctx.read();

  expect({ room, full: read.tools[0]?.full, issues: read.issues }).toStrictEqual({
    room: { kind: 'no-room', period: 'day', resetsOn: null },
    full: null,
    issues: [expect.stringContaining("can't read the allowances you set")],
  });
});

test.each([['charges'], ['settings-settings']])(
  'it charges nothing while its %s projection misses an event',
  async (projection) => {
    const ctx = await setupTest();

    await seedSkippedEvent(ctx.testHost.store, projection);

    const room = await ctx.charge({ key: 'call-1', dollars: 0.01 });
    const read = await ctx.read();

    expect({ room, issues: read.issues }).toStrictEqual({
      room: { kind: 'no-room', period: 'day', resetsOn: null },
      issues: [expect.stringContaining('every paid tool waits')],
    });
  },
);

test('it keeps, shows and holds one rounded allowance', async () => {
  const ctx = await setupTest();

  await ctx.you.act('spending.set-allowance', {
    tool: 'orchard.search',
    period: 'day',
    dollars: 0.0000004,
  });

  await ctx.charge({ key: 'call-1', dollars: 0.0000004 });

  const room = await ctx.charge({ key: 'call-2', dollars: 0.0000004 });
  const read = await ctx.read();

  expect({ room, day: read.tools[0]?.allowances.day }).toStrictEqual({
    room: { kind: 'no-room', period: 'day', resetsOn: '2026-11-05' },
    day: 0.000001,
  });
});

test('it changes one period of one tool, and leaves the others as they are', async () => {
  const ctx = await setupTest();

  await ctx.you.act('spending.set-allowance', { tool: 'orchard.draw', period: 'week', dollars: 7 });

  await ctx.you.act('spending.set-allowance', {
    tool: 'orchard.search',
    period: 'day',
    dollars: 12,
  });

  const read = await ctx.read();

  expect(read.tools.map((tool) => tool.allowances)).toStrictEqual([
    { day: 12, week: null, month: 50 },
    { day: 2, week: 7, month: null },
  ]);
});

test('it keeps the dollars of a change out of what the activity tells', async () => {
  const ctx = await setupTest();

  await ctx.you.act('spending.set-allowance', {
    tool: 'orchard.search',
    period: 'day',
    dollars: 77,
  });

  const activity = await ctx.you.actByName('kernel.activity', {});

  expect(JSON.stringify(activity)).not.toInclude('77');
});

test('it refuses a tool that the app has no list entry for, with the names that are', async () => {
  const ctx = await setupTest();

  const set = await ctx.you.act('spending.set-allowance', {
    tool: 'pond.fish',
    period: 'day',
    dollars: 1,
  });

  const listed = await ctx.you.act('spending.list-charges', { tool: 'pond.fish', period: 'day' });

  const refusal = {
    kind: 'no-tool',
    tool: 'pond.fish',
    tools: ['orchard.search', 'orchard.draw'],
  };

  expect([set, listed]).toStrictEqual([
    expect.objectContaining({ kind: 'refused', refusal }),
    expect.objectContaining({ kind: 'refused', refusal }),
  ]);
});

test('it lists the charges of the period that runs now, oldest first', async () => {
  const ctx = await setupTest();

  const startMs = ctx.testHost.clock.now();

  await ctx.charge({ key: 'yesterday', dollars: 1 });

  ctx.testHost.clock.advance(24 * 60 * 60_000);

  await ctx.charge({ key: 'call-1', dollars: 1 });
  await ctx.charge({ key: 'call-2', dollars: 0.5 });
  await ctx.settle('call-1', false);

  const listed = await ctx.you.act('spending.list-charges', {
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
      ],
      isCut: false,
    },
  });
});

test('it counts what each model cost today and this month', async () => {
  const ctx = await setupTest();

  await ctx.record({});

  ctx.testHost.clock.advance(24 * 60 * 60_000);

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
  ['whose reported use costs more than any request does', { model: 'oak' }, 1],
  ['that the provider refused', { usage: null, isFree: true, error: 'auth' }, 0],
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

  await seedSkippedEvent(ctx.testHost.store, 'requests');

  const read = await ctx.read();

  expect(read.issues).toStrictEqual([expect.stringContaining('may have cost more')]);
});

test('it shows a second currency at its rate, and takes its code in lower case', async () => {
  const ctx = await setupTest();

  await ctx.you.act('spending.show-in', { currency: 'eur' });

  const known = await ctx.read();

  await ctx.you.act('spending.show-in', { currency: 'NZD' });

  const unknown = await ctx.read();

  await ctx.you.act('spending.show-in', { currency: null });

  const none = await ctx.read();

  expect([known.shown, unknown.shown, none.shown]).toStrictEqual([
    { currency: 'EUR', rate: { dollars: '1.084', date: '2026-11-04' } },
    { currency: 'NZD', rate: null },
    { currency: null, rate: null },
  ]);
});

test('it refuses a second currency in an app that keeps no rates', async () => {
  const spending = createSpending({
    allowances: {},
    findPrice: () => Promise.resolve(null),
    readZone: () => Promise.resolve('UTC'),
  });

  const testHost = await startTestHost({ features: [spending.feature] });

  const you = testHost.capability();

  const result = await you.act('spending.show-in', { currency: 'EUR' });
  const read = await you.act('spending.read', {});

  expect([result, read]).toMatchObject([
    { kind: 'refused', refusal: { kind: 'no-rates' } },
    { kind: 'done', value: { shown: null, tools: [] } },
  ]);
});

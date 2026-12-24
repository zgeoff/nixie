import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { createTimerParts } from '../create-timer-parts.ts';
import type { PassReason } from '../schedule/pick-due-fire.ts';
import type { RepeatSchedule } from '../schedule/types.ts';
import { buildGardenFeature, recordDelivery } from '../test-utils/build-garden-feature.ts';
import type { PassedQuery } from '../types.ts';

async function setupTest(startAt: string) {
  const garden = buildGardenFeature();

  const scheduled = createTimerParts({
    handlers: {
      garden: garden.handler(recordDelivery),
      shed: garden.handler(recordDelivery),
    },
  });

  const host = await startTestHost({
    features: [scheduled.feature, garden.feature],
    startMs: Date.parse(startAt),
  });

  return {
    repeat: (key: string, schedule: Pick<RepeatSchedule, 'repeat'> & Partial<RepeatSchedule>) =>
      host.write(scheduled.feature, (tx) =>
        scheduled.timers.repeat(tx.wired, {
          key: `garden/${key}`,
          topic: 'garden',
          schedule: { zone: 'UTC', catchUp: 'once', ...schedule },
          payload: {},
        }),
      ),
    at: (topic: string, key: string, at: string) =>
      host.write(scheduled.feature, (tx) =>
        scheduled.timers.at(tx.wired, {
          key: `${topic}/${key}`,
          topic,
          dueAtMs: Date.parse(at),
          payload: {},
        }),
      ),
    runAt: async (at: string) => {
      host.clock.advance(Date.parse(at) - host.clock.now());

      await host.runWorker('timers.due-timers');
    },
    readPassed: (query: Partial<PassedQuery> = {}) =>
      host.read(scheduled.feature, (tx) =>
        scheduled.timers.readPassed(tx.wired, { topic: 'garden', sinceMs: 0, ...query }),
      ),
  };
}

test('it gives a time that came late, with when it came', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat('water', { repeat: { frequency: 'daily', at: ['07:00'] } });
  await ctx.runAt('2027-06-01T10:00Z');

  const passed = await ctx.readPassed();

  expect(passed).toStrictEqual([
    {
      key: 'garden/water',
      dueAtMs: Date.parse('2027-06-01T07:00Z'),
      cameAtMs: Date.parse('2027-06-01T10:00Z'),
      missed: 0,
      reason: null,
    },
  ]);
});

test('it gives a single time that came late', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.at('garden', 'prune', '2027-06-01T12:00Z');
  await ctx.runAt('2027-06-01T20:00Z');

  const passed = await ctx.readPassed();

  expect(passed).toStrictEqual([
    {
      key: 'garden/prune',
      dueAtMs: Date.parse('2027-06-01T12:00Z'),
      cameAtMs: Date.parse('2027-06-01T20:00Z'),
      missed: 0,
      reason: null,
    },
  ]);
});

test('it gives a time that passed, with the newest it covers and how many went before', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat('water', { repeat: { frequency: 'daily', at: ['07:00'] } });
  await ctx.runAt('2027-06-04T00:00Z');

  const passed = await ctx.readPassed();

  expect(passed).toStrictEqual([
    {
      key: 'garden/water',
      dueAtMs: Date.parse('2027-06-03T07:00Z'),
      cameAtMs: null,
      missed: 2,
      reason: 'too-late',
    },
  ]);
});

test('it says that a daily time 17 hours late was too late', async () => {
  const ctx = await setupTest('2027-06-01T02:00Z');

  await ctx.repeat('water', { repeat: { frequency: 'daily', at: ['03:00'] } });
  await ctx.runAt('2027-06-01T20:00Z');

  const passed = await ctx.readPassed();

  expect(passed).toStrictEqual([
    {
      key: 'garden/water',
      dueAtMs: Date.parse('2027-06-01T03:00Z'),
      cameAtMs: null,
      missed: 0,
      reason: 'too-late',
    },
  ]);
});

test.each<{
  reason: PassReason;
  dueAt: string;
  missed: number;
  schedule: Pick<RepeatSchedule, 'repeat'> & Partial<RepeatSchedule>;
}>([
  {
    reason: 'catch-up-off',
    dueAt: '2027-06-01T07:00Z',
    missed: 0,
    schedule: { repeat: { frequency: 'daily', at: ['07:00'] }, catchUp: 'skip' },
  },
  {
    reason: 'outside-hours',
    dueAt: '2027-06-01T07:00Z',
    missed: 1,
    schedule: { repeat: { frequency: 'hourly' }, hours: { from: '06:00', until: '07:00' } },
  },
])('it says $reason of a time that passed for it', async (row) => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat('water', row.schedule);
  await ctx.runAt('2027-06-01T07:20Z');

  const passed = await ctx.readPassed();

  expect(passed).toStrictEqual([
    {
      key: 'garden/water',
      dueAtMs: Date.parse(row.dueAt),
      cameAtMs: null,
      missed: row.missed,
      reason: row.reason,
    },
  ]);
});

test('it leaves out a time that came within a minute', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat('water', { repeat: { frequency: 'daily', at: ['07:00'] } });
  await ctx.runAt('2027-06-01T07:01Z');

  const passed = await ctx.readPassed();

  expect(passed).toStrictEqual([]);
});

test('it gives the newest first, from the time asked for, of the one feature', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.at('garden', 'a/one', '2027-06-01T01:00Z');
  await ctx.at('garden', 'a/two', '2027-06-01T02:00Z');
  await ctx.at('garden', 'b/three', '2027-06-01T03:00Z');
  await ctx.at('shed', 'four', '2027-06-01T04:00Z');
  await ctx.runAt('2027-06-01T09:00Z');

  const since = await ctx.readPassed({ sinceMs: Date.parse('2027-06-01T02:00Z') });
  const under = await ctx.readPassed({ keyPrefix: 'garden/a/' });

  expect([since, under].map((times) => times.map((time) => time.key))).toStrictEqual([
    ['garden/b/three', 'garden/a/two'],
    ['garden/a/two', 'garden/a/one'],
  ]);
});

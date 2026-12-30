import { expect, test } from 'bun:test';
import { seedDamagedPayload } from '@heynixie/events/test-utils';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { createTimerParts } from '../create-timer-parts.ts';
import { buildGardenFeature, recordDelivery } from '../test-utils/build-garden-feature.ts';
import type { GardenAnswer } from '../test-utils/build-garden-feature.ts';
import type { RepeatDraft } from '../types.ts';

async function setupTest() {
  const garden = buildGardenFeature();
  const script: { answer: GardenAnswer } = { answer: recordDelivery };

  const scheduled = createTimerParts({
    handlers: {
      garden: garden.handler((tx, due) =>
        script.answer(tx, { ...due, key: `${due.key}/${String(due.dueAtMs)}` }),
      ),
    },
  });

  const host = await startTestHost({
    features: [scheduled.feature, garden.feature],
    startMs: Date.parse('2027-06-01T00:00Z'),
  });

  const daily: RepeatDraft = {
    key: 'garden/water',
    topic: 'garden',
    schedule: { repeat: { frequency: 'daily', at: ['07:00'] }, zone: 'UTC', catchUp: 'once' },
    payload: { bed: 'north' },
  };

  const readRepeat = () =>
    host.read(scheduled.feature, (tx) =>
      tx.db
        .selectFrom('timers_repeats')
        .selectAll()
        .where('key', '=', 'garden/water')
        .executeTakeFirst(),
    );

  return {
    script,
    daily,
    repeatDuring: scheduled.timers.repeat,
    isSameSchedule: () =>
      host.read(scheduled.feature, (tx) =>
        scheduled.timers.isSameSchedule(tx.wired, daily.key, daily.schedule),
      ),
    repeat: (more: Partial<RepeatDraft> = {}) =>
      host.write(scheduled.feature, (tx) =>
        scheduled.timers.repeat(tx.wired, { ...daily, ...more }),
      ),
    skip: () =>
      host.write(scheduled.feature, (tx) => scheduled.timers.skip(tx.wired, 'garden/water')),
    postpone: (until: string) =>
      host.write(scheduled.feature, (tx) =>
        scheduled.timers.postpone(tx.wired, 'garden/water', Date.parse(until)),
      ),
    damage: async () => {
      const row = await readRepeat();

      invariant(row !== undefined, 'the repeat was set');

      await seedDamagedPayload(host.store, row.set_event_id);
    },
    runAt: async (at: string) => {
      host.clock.advance(Date.parse(at) - host.clock.now());

      await host.runWorker('timers.due-timers');
    },
    readContent: async () => {
      const row = await readRepeat();

      invariant(row !== undefined, 'the repeat was set');

      return host.read(scheduled.feature, (tx) => tx.readPayload(row.set_event_id));
    },
    readHeadSeq: () => host.read(scheduled.feature, (tx) => tx.readHeadSeq()),
    readNext: async () => {
      const times = await host.read(scheduled.feature, (tx) =>
        scheduled.timers.readNext(tx.wired, 'garden/water', 2),
      );

      return times.map((atMs) => new Date(atMs).toISOString().slice(0, 16));
    },
    readDelivered: async () => {
      const rows = await host.read(garden.feature, (tx) => garden.readDeliveries(tx));

      return rows.map((row) => [new Date(row.dueAtMs).toISOString().slice(0, 16), row.payload]);
    },
    writeDelivery: (id: string) => host.write(garden.feature, (tx) => garden.seedDelivery(tx, id)),
    forget: (id: string) =>
      host.capability().actByName('kernel.forget', { subject: { type: 'garden.delivery', id } }),
  };
}

test('it keeps a skip when weekdays are reordered', async () => {
  const ctx = await setupTest();

  const repeat = { frequency: 'weekly', at: ['07:00'] } as const;

  await ctx.repeat({
    schedule: { ...ctx.daily.schedule, repeat: { ...repeat, byDay: ['wed', 'tue'] } },
  });

  await ctx.skip();

  const next = await ctx.repeat({
    schedule: { ...ctx.daily.schedule, repeat: { ...repeat, byDay: ['tue', 'wed'] } },
  });

  expect(next).toStrictEqual({ nextAtMs: Date.parse('2027-06-02T07:00Z') });
});

test('it keeps a skip when the times of day are reordered, and one is given twice', async () => {
  const ctx = await setupTest();

  await ctx.repeat({
    schedule: { ...ctx.daily.schedule, repeat: { frequency: 'daily', at: ['07:00', '19:00'] } },
  });

  await ctx.skip();

  const next = await ctx.repeat({
    schedule: {
      ...ctx.daily.schedule,
      repeat: { frequency: 'daily', at: ['19:00', '07:00', '19:00'] },
    },
  });

  expect(next).toStrictEqual({ nextAtMs: Date.parse('2027-06-01T19:00Z') });
});

test('it keeps a postponement when months and month days are reordered', async () => {
  const ctx = await setupTest();

  const repeat = { frequency: 'yearly', at: ['07:00'] } as const;

  await ctx.repeat({
    schedule: {
      ...ctx.daily.schedule,
      repeat: { ...repeat, byMonth: [7, 6], byMonthDay: [2, 1] },
    },
  });

  await ctx.postpone('2027-06-01T10:00Z');

  const next = await ctx.repeat({
    schedule: {
      ...ctx.daily.schedule,
      repeat: { ...repeat, byMonth: [6, 7], byMonthDay: [1, 2] },
    },
  });

  expect(next).toStrictEqual({ nextAtMs: Date.parse('2027-06-01T10:00Z') });
});

test('it keeps the start date and a skip when the same schedule is set on another day', async () => {
  const ctx = await setupTest();

  await ctx.repeat();
  await ctx.runAt('2027-06-02T00:00Z');
  await ctx.skip();
  await ctx.repeat({ payload: { bed: 'south' } });

  expect({ next: await ctx.readNext(), content: await ctx.readContent() }).toStrictEqual({
    next: ['2027-06-03T07:00', '2027-06-04T07:00'],
    content: {
      kind: 'present',
      payload: {
        schedule: {
          repeat: { frequency: 'daily', at: ['07:00'], starts: '2027-06-01' },
          zone: 'UTC',
          catchUp: 'once',
        },
        payload: { bed: 'south' },
      },
    },
  });
});

test('it keeps a time the user moved when the same schedule is set again', async () => {
  const ctx = await setupTest();

  await ctx.repeat();
  await ctx.postpone('2027-06-01T10:00Z');

  const set = await ctx.repeat({ payload: { bed: 'south' } });

  expect({ set, next: await ctx.readNext() }).toStrictEqual({
    set: { nextAtMs: Date.parse('2027-06-01T10:00Z') },
    next: ['2027-06-01T10:00', '2027-06-02T07:00'],
  });
});

test('it hands the new payload over at the next time', async () => {
  const ctx = await setupTest();

  await ctx.repeat();
  await ctx.repeat({ payload: { bed: 'south' } });
  await ctx.runAt('2027-06-01T07:00Z');

  const delivered = await ctx.readDelivered();

  expect(delivered).toStrictEqual([['2027-06-01T07:00', '{"bed":"south"}']]);
});

test('it goes on after a forget of what it served before', async () => {
  const ctx = await setupTest();

  await ctx.writeDelivery('bed-1');
  await ctx.repeat({ subjects: [{ type: 'garden.delivery', id: 'bed-1' }] });
  await ctx.repeat({ subjects: [{ type: 'garden.delivery', id: 'bed-2' }] });

  const forgotten = await ctx.forget('bed-1');

  await ctx.runAt('2027-06-01T07:00Z');

  const delivered = await ctx.readDelivered();

  expect(forgotten).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { erasedEvents: 1 },
    sources: [],
    changed: expect.any(String),
  });

  expect(delivered).toStrictEqual([['2027-06-01T07:00', '{"bed":"north"}']]);
});

test('it goes on after a forget of what it served before, when it was set again as it came due', async () => {
  const ctx = await setupTest();

  ctx.script.answer = () => Promise.reject(new Error('the hose burst'));

  await ctx.writeDelivery('bed-1');
  await ctx.repeat({ subjects: [{ type: 'garden.delivery', id: 'bed-1' }] });
  await ctx.runAt('2027-06-01T07:00Z');
  await ctx.repeat({ subjects: [{ type: 'garden.delivery', id: 'bed-2' }] });

  const forgotten = await ctx.forget('bed-1');

  ctx.script.answer = recordDelivery;

  await ctx.runAt('2027-06-01T07:01Z');

  const delivered = await ctx.readDelivered();

  expect(forgotten).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { erasedEvents: 1 },
    sources: [],
    changed: expect.any(String),
  });

  expect(delivered).toStrictEqual([['2027-06-01T07:00', '{"bed":"north"}']]);
});

test('it comes once when its feature sets it again, for another subject, as it runs', async () => {
  const ctx = await setupTest();

  ctx.script.answer = async (tx, due) => {
    await ctx.repeatDuring(tx.wired, {
      ...ctx.daily,
      subjects: [{ type: 'garden.delivery', id: 'bed-2' }],
    });

    return recordDelivery(tx, due);
  };

  await ctx.repeat({ subjects: [{ type: 'garden.delivery', id: 'bed-1' }] });
  await ctx.runAt('2027-06-01T07:00Z');
  await ctx.runAt('2027-06-02T07:00Z');

  const delivered = await ctx.readDelivered();

  expect(delivered.map(([dueAt]) => dueAt)).toStrictEqual(['2027-06-01T07:00', '2027-06-02T07:00']);
});

test('it writes nothing when the same repeat is set again', async () => {
  const ctx = await setupTest();

  await ctx.repeat();

  const before = await ctx.readHeadSeq();
  const again = await ctx.repeat();

  expect({ again, after: await ctx.readHeadSeq() }).toStrictEqual({
    again: { nextAtMs: Date.parse('2027-06-01T07:00Z') },
    after: before,
  });
});

test('it comes once when its feature sets it again, with another payload, as it runs', async () => {
  const ctx = await setupTest();

  ctx.script.answer = async (tx, due) => {
    await ctx.repeatDuring(tx.wired, { ...ctx.daily, payload: { bed: 'south' } });

    return recordDelivery(tx, due);
  };

  await ctx.repeat();
  await ctx.runAt('2027-06-01T07:00Z');
  await ctx.runAt('2027-06-02T07:00Z');

  const delivered = await ctx.readDelivered();

  expect(delivered).toStrictEqual([
    ['2027-06-01T07:00', '{"bed":"north"}'],
    ['2027-06-02T07:00', '{"bed":"south"}'],
  ]);
});

test('it drops a skip when the schedule changes', async () => {
  const ctx = await setupTest();

  await ctx.repeat();
  await ctx.skip();

  await ctx.repeat({
    schedule: { repeat: { frequency: 'daily', at: ['08:00'] }, zone: 'UTC', catchUp: 'once' },
  });

  const next = await ctx.readNext();

  expect(next).toStrictEqual(['2027-06-01T08:00', '2027-06-02T08:00']);
});

test('it comes from the next hour once an hourly schedule drops its start date', async () => {
  const ctx = await setupTest();

  await ctx.repeat({
    schedule: {
      repeat: { frequency: 'hourly', starts: '2027-07-01' },
      zone: 'UTC',
      catchUp: 'once',
    },
  });

  const set = await ctx.repeat({
    schedule: { repeat: { frequency: 'hourly' }, zone: 'UTC', catchUp: 'once' },
  });

  expect(set).toStrictEqual({ nextAtMs: Date.parse('2027-06-01T01:00Z') });
});

test('it comes today when a daily schedule drops a future start date', async () => {
  const ctx = await setupTest();

  const schedule = {
    ...ctx.daily.schedule,
    zone: 'America/Los_Angeles',
    repeat: { frequency: 'daily', at: ['19:00'] },
  } as const;

  await ctx.repeat({
    schedule: { ...schedule, repeat: { ...schedule.repeat, starts: '2027-06-01' } },
  });

  const set = await ctx.repeat({ schedule });

  expect(set).toStrictEqual({ nextAtMs: Date.parse('2027-06-01T02:00Z') });
});

test('it reports no match for a damaged schedule', async () => {
  const ctx = await setupTest();

  await ctx.repeat();
  await ctx.damage();

  const same = await ctx.isSameSchedule();

  expect(same).toBe(false);
});

test('it takes the same schedule in place of one that is damaged', async () => {
  const ctx = await setupTest();

  await ctx.repeat();
  await ctx.damage();
  await ctx.repeat();
  await ctx.runAt('2027-06-01T07:00Z');

  const delivered = await ctx.readDelivered();

  expect(delivered).toStrictEqual([['2027-06-01T07:00', '{"bed":"north"}']]);
});

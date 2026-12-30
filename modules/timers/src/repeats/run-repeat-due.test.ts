import { expect, test } from 'bun:test';
import { EVENTS_OWNER } from '@heynixie/events';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createTimerParts } from '../create-timer-parts.ts';
import type { PassReason } from '../schedule/pick-due-fire.ts';
import type { RepeatSchedule } from '../schedule/types.ts';
import { buildGardenFeature, recordDelivery } from '../test-utils/build-garden-feature.ts';
import type { GardenAnswer, GardenTx } from '../test-utils/build-garden-feature.ts';
import { readRepeat } from './read-repeat.ts';

async function setupTest(startAt: string) {
  const key = 'garden/water';

  const everyDayAtNine: RepeatSchedule = {
    repeat: { frequency: 'daily', at: ['09:00'] },
    zone: 'owner',
    catchUp: 'once',
  };

  const user = { zone: 'Europe/Berlin' };
  const script: { answer: GardenAnswer } = { answer: recordDelivery };
  const missed: number[] = [];
  const keys: string[] = [];

  const createParts = () => {
    const garden = buildGardenFeature();

    const scheduled = createTimerParts({
      handlers: {
        garden: garden.handler((tx, due) => {
          missed.push(due.missed);
          keys.push(due.key);

          return script.answer(tx, { ...due, key: `${due.key}/${String(due.dueAtMs)}` });
        }),
      },
      readZone: () => Promise.resolve(user.zone),
    });

    return { garden, scheduled, features: [scheduled.feature, garden.feature] as const };
  };

  const current = { parts: createParts() };

  const first = await startTestHost({
    features: current.parts.features,
    startMs: Date.parse(startAt),
  });

  const running = { host: first };
  const timers = () => current.parts.scheduled.timers;

  return {
    user,
    script,
    missed,
    keys,
    repeat: (more: Partial<RepeatSchedule> = {}) =>
      running.host.write(current.parts.scheduled.feature, (tx) =>
        timers().repeat(tx.wired, {
          key,
          topic: 'garden',
          schedule: { ...everyDayAtNine, ...more },
          payload: {},
          subjects: [{ type: 'garden.delivery', id: 'bed-1' }],
        }),
      ),

    // What a feature may do to its own repeat while that repeat's time is with it.
    repeatDuring: (tx: GardenTx, more: Partial<RepeatSchedule>) =>
      timers().repeat(tx.wired, {
        key,
        topic: 'garden',
        schedule: { ...everyDayAtNine, ...more },
        payload: {},
      }),
    cancelDuring: (tx: GardenTx) => timers().cancel(tx.wired, key),
    postponeDuring: (tx: GardenTx, until: string) =>
      timers().postpone(tx.wired, key, Date.parse(until)),
    countPending: async () => {
      const rows = await running.host.read(current.parts.scheduled.feature, (tx) =>
        tx.db.selectFrom('timers_timers').select('key').where('state', '=', 'pending').execute(),
      );

      return rows.length;
    },
    skip: () =>
      running.host.write(current.parts.scheduled.feature, (tx) => timers().skip(tx.wired, key)),
    postpone: (until: string) =>
      running.host.write(current.parts.scheduled.feature, (tx) =>
        timers().postpone(tx.wired, key, Date.parse(until)),
      ),
    cancel: () =>
      running.host.write(current.parts.scheduled.feature, (tx) => timers().cancel(tx.wired, key)),
    readNext: async (count: number) => {
      const times = await running.host.read(current.parts.scheduled.feature, (tx) =>
        timers().readNext(tx.wired, key, count),
      );

      return times.map((atMs) => new Date(atMs).toISOString().slice(0, 16));
    },

    // Moves the clock to a moment and lets the timers worker look.
    runAt: async (at: string) => {
      first.clock.advance(Date.parse(at) - first.clock.now());

      await running.host.runWorker('timers.due-timers');
    },
    readFired: async () => {
      const rows = await running.host.read(current.parts.garden.feature, (tx) =>
        current.parts.garden.readDeliveries(tx),
      );

      return rows.map((row) => new Date(row.dueAtMs).toISOString().slice(0, 16));
    },
    remind: (at: string) =>
      running.host.write(current.parts.scheduled.feature, (tx) =>
        timers().at(tx.wired, {
          key: 'garden/prune',
          topic: 'garden',
          dueAtMs: Date.parse(at),
          payload: {},
        }),
      ),
    readPassed: async () => {
      const firedSchema = z.object({
        passed: z
          .object({
            key: z.string(),
            dueAtMs: z.int(),
            cameAtMs: z.int().nullable(),
            missed: z.int(),
            reason: z.string().nullable(),
          })
          .nullable(),
      });

      const rows = await running.host.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('clear')
          .where('kind', '=', 'timers.fired')
          .orderBy('seq')
          .execute(),
      );

      return rows
        .flatMap((row) => firedSchema.parse(JSON.parse(row.clear)).passed ?? [])
        .map((time) => ({
          key: time.key,
          dueAt: new Date(time.dueAtMs).toISOString().slice(0, 16),
          cameAt:
            time.cameAtMs === null ? null : new Date(time.cameAtMs).toISOString().slice(0, 16),
          missed: time.missed,
          reason: time.reason,
        }))
        .toSorted((left, right) => left.key.localeCompare(right.key));
    },
    pause: () => running.host.capability().actByName('kernel.pause', {}),
    resume: () => running.host.capability().actByName('kernel.resume', {}),
    forgetRepeat: () =>
      running.host.capability().actByName('kernel.forget', {
        subject: { type: 'timers.repeat', id: key },
      }),
    readArmedKey: async () => {
      const repeat = await running.host.read(current.parts.scheduled.feature, (tx) =>
        readRepeat(tx.db, key),
      );

      invariant(typeof repeat?.timer_key === 'string', 'the repeat has an armed time');

      return repeat.timer_key;
    },
    forgetTimer: (id: string) =>
      running.host.capability().actByName('kernel.forget', {
        subject: { type: 'timers.timer', id },
      }),
    writeDelivery: (id: string) =>
      running.host.write(current.parts.garden.feature, (tx) =>
        current.parts.garden.seedDelivery(tx, id),
      ),
    forgetBed: () =>
      running.host
        .capability()
        .actByName('kernel.forget', { subject: { type: 'garden.delivery', id: 'bed-1' } }),
    restart: async () => {
      current.parts = createParts();

      running.host = await running.host.restart(current.parts.features);
    },
  };
}

test('it comes at the same local time before and after the clocks go forward', async () => {
  const ctx = await setupTest('2027-03-26T12:00Z');

  await ctx.repeat();
  await ctx.runAt('2027-03-27T08:00Z');
  await ctx.runAt('2027-03-28T07:00Z');
  await ctx.runAt('2027-03-29T07:00Z');

  const fired = await ctx.readFired();

  expect(fired).toStrictEqual(['2027-03-27T08:00', '2027-03-28T07:00', '2027-03-29T07:00']);
});

test('it fires once per local day across an autumn repeat, at the first of the 2 times', async () => {
  const ctx = await setupTest('2027-10-30T12:00Z');

  await ctx.repeat({ repeat: { frequency: 'daily', at: ['02:30'] } });
  await ctx.runAt('2027-10-31T00:30Z');
  await ctx.runAt('2027-10-31T01:30Z');
  await ctx.runAt('2027-11-01T01:30Z');

  const fired = await ctx.readFired();

  expect(fired).toStrictEqual(['2027-10-31T00:30', '2027-11-01T01:30']);
});

test('it fires once per local day across a spring gap that skips the slot', async () => {
  const ctx = await setupTest('2027-03-27T12:00Z');

  await ctx.repeat({ repeat: { frequency: 'daily', at: ['02:30'] } });
  await ctx.runAt('2027-03-28T01:30Z');
  await ctx.runAt('2027-03-29T00:30Z');

  const fired = await ctx.readFired();

  expect(fired).toStrictEqual(['2027-03-28T01:00', '2027-03-29T00:30']);
});

test('it drops the next time and keeps the ones after it, across a restart', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();

  const skipped = await ctx.skip();

  await ctx.restart();
  await ctx.runAt('2027-06-01T07:00Z');
  await ctx.runAt('2027-06-02T07:00Z');

  expect({ skipped, fired: await ctx.readFired() }).toStrictEqual({
    skipped: {
      kind: 'skipped',
      skippedMs: Date.parse('2027-06-01T07:00Z'),
      nextAtMs: Date.parse('2027-06-02T07:00Z'),
    },
    fired: ['2027-06-02T07:00'],
  });
});

test('it moves the next time alone', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();
  await ctx.postpone('2027-06-01T15:00Z');

  const next = await ctx.readNext(3);

  await ctx.runAt('2027-06-01T07:00Z');
  await ctx.runAt('2027-06-01T15:00Z');
  await ctx.runAt('2027-06-02T07:00Z');

  expect({ next, fired: await ctx.readFired() }).toStrictEqual({
    next: ['2027-06-01T15:00', '2027-06-02T07:00', '2027-06-03T07:00'],
    fired: ['2027-06-01T15:00', '2027-06-02T07:00'],
  });
});

test.each([
  ['2027-05-31T23:00Z', { kind: 'past' as const }],
  ['2027-06-01T07:00Z', { kind: 'not-later' as const, nextAtMs: Date.parse('2027-06-01T07:00Z') }],
  [
    '2027-06-02T07:00Z',
    { kind: 'too-far' as const, followingAtMs: Date.parse('2027-06-02T07:00Z') },
  ],
])('it refuses to move the next time to %s, with %p', async (until, refusal) => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();

  const moved = await ctx.postpone(until);
  const next = await ctx.readNext(1);

  expect({ moved, next }).toStrictEqual({ moved: refusal, next: ['2027-06-01T07:00'] });
});

test('it refuses to move the next time of a repeat that was cancelled', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();
  await ctx.cancel();

  const moved = await ctx.postpone('2027-06-01T15:00Z');

  expect(moved).toStrictEqual({ kind: 'not-pending' });
});

test('it moves a moved time again, back towards the time it was for', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();
  await ctx.postpone('2027-06-01T15:00Z');
  await ctx.postpone('2027-06-01T12:00Z');

  const next = await ctx.readNext(2);

  expect(next).toStrictEqual(['2027-06-01T12:00', '2027-06-02T07:00']);
});

test('it arms nothing after a time whose feature cancelled the repeat', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();

  ctx.script.answer = async (tx) => {
    await ctx.cancelDuring(tx);
  };

  await ctx.runAt('2027-06-01T07:00Z');

  const pending = await ctx.countPending();

  expect(pending).toBe(0);
});

test('it keeps only the schedule its feature set while a time was with it', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();

  ctx.script.answer = async (tx) => {
    await ctx.repeatDuring(tx, { repeat: { frequency: 'daily', at: ['18:00'] } });
  };

  await ctx.runAt('2027-06-01T07:00Z');

  const pending = await ctx.countPending();
  const next = await ctx.readNext(2);

  expect({ pending, next }).toStrictEqual({
    pending: 1,
    next: ['2027-06-01T16:00', '2027-06-02T16:00'],
  });
});

test('it keeps a replacement schedule when both schedules have the same next time', async () => {
  const ctx = await setupTest('2027-03-12T00:00Z');

  await ctx.repeat({ zone: 'America/New_York' });

  ctx.script.answer = async (tx) => {
    await ctx.repeatDuring(tx, { zone: 'America/Lima' });
  };

  await ctx.runAt('2027-03-12T14:00Z');

  ctx.script.answer = recordDelivery;

  await ctx.runAt('2027-03-13T14:00Z');

  const next = await ctx.readNext(1);

  expect(next).toStrictEqual(['2027-03-14T14:00']);
});

test('it keeps the time its feature moved while that time was with it', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();

  ctx.script.answer = async (tx) => {
    await ctx.postponeDuring(tx, '2027-06-01T15:00Z');
  };

  await ctx.runAt('2027-06-01T07:00Z');

  const pending = await ctx.countPending();
  const next = await ctx.readNext(2);

  expect({ pending, next }).toStrictEqual({
    pending: 1,
    next: ['2027-06-01T15:00', '2027-06-02T07:00'],
  });
});

test('it catches up once and counts missed times since registration', async () => {
  const ctx = await setupTest('2027-05-30T12:00Z');

  await ctx.repeat();
  await ctx.runAt('2027-06-01T09:00Z');
  await ctx.runAt('2027-06-01T10:00Z');
  await ctx.runAt('2027-06-02T07:00Z');

  expect({ fired: await ctx.readFired(), missed: ctx.missed }).toStrictEqual({
    fired: ['2027-06-01T07:00', '2027-06-02T07:00'],
    missed: [1, 0],
  });
});

test('it starts with the first time after registration', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.runAt('2027-06-01T07:00Z');
  await ctx.repeat();

  const next = await ctx.readNext(1);

  expect(next).toStrictEqual(['2027-06-02T07:00']);
});

test('it comes once after nixie was off for days, and counts what was missed', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();
  await ctx.restart();
  await ctx.runAt('2027-06-04T09:00Z');
  await ctx.runAt('2027-06-05T07:00Z');

  expect({ fired: await ctx.readFired(), missed: ctx.missed }).toStrictEqual({
    fired: ['2027-06-04T07:00', '2027-06-05T07:00'],
    missed: [3, 0],
  });
});

test('it passes over a daily time that comes 17 hours late, and comes the next day', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();
  await ctx.restart();
  await ctx.runAt('2027-06-02T00:00Z');
  await ctx.runAt('2027-06-02T07:00Z');

  const fired = await ctx.readFired();

  expect(fired).toStrictEqual(['2027-06-02T07:00']);
});

test('it passes over a time that nixie is back for outside its hours', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat({ hours: { from: '08:00', until: '17:00' } });
  await ctx.runAt('2027-06-01T20:00Z');
  await ctx.runAt('2027-06-02T07:00Z');

  const fired = await ctx.readFired();

  expect(fired).toStrictEqual(['2027-06-02T07:00']);
});

test('it passes over a late time when its schedule catches nothing up', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat({ catchUp: 'skip' });
  await ctx.runAt('2027-06-01T08:00Z');
  await ctx.runAt('2027-06-02T07:00Z');

  const fired = await ctx.readFired();

  expect(fired).toStrictEqual(['2027-06-02T07:00']);
});

test('it waits out a pause, then comes once', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();
  await ctx.pause();
  await ctx.runAt('2027-06-01T07:00Z');

  const whilePaused = await ctx.readFired();

  await ctx.resume();
  await ctx.runAt('2027-06-01T08:00Z');

  expect({
    whilePaused,
    fired: await ctx.readFired(),
    passed: await ctx.readPassed(),
  }).toStrictEqual({
    whilePaused: [],
    fired: ['2027-06-01T07:00'],
    passed: [
      {
        key: 'garden/water',
        dueAt: '2027-06-01T07:00',
        cameAt: '2027-06-01T08:00',
        missed: 0,
        reason: null,
      },
    ],
  });
});

test('it passes over a time that a pause held past half the interval, and says why', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();
  await ctx.pause();
  await ctx.runAt('2027-06-01T07:00Z');
  await ctx.runAt('2027-06-01T20:00Z');
  await ctx.resume();
  await ctx.runAt('2027-06-01T20:01Z');

  expect({ fired: await ctx.readFired(), passed: await ctx.readPassed() }).toStrictEqual({
    fired: [],
    passed: [
      {
        key: 'garden/water',
        dueAt: '2027-06-01T07:00',
        cameAt: null,
        missed: 0,
        reason: 'too-late',
      },
    ],
  });
});

test('it keeps the newest time that passed, and counts the ones before it', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat({ repeat: { frequency: 'daily', at: ['07:00'] }, zone: 'UTC' });
  await ctx.runAt('2027-06-04T00:00Z');

  const passed = await ctx.readPassed();

  expect(passed).toStrictEqual([
    { key: 'garden/water', dueAt: '2027-06-03T07:00', cameAt: null, missed: 2, reason: 'too-late' },
  ]);
});

test.each<{ reason: PassReason; missed: number; schedule: Partial<RepeatSchedule> }>([
  {
    reason: 'catch-up-off',
    missed: 0,
    schedule: { repeat: { frequency: 'daily', at: ['07:00'] }, catchUp: 'skip' },
  },
  {
    reason: 'outside-hours',
    missed: 1,
    schedule: { repeat: { frequency: 'hourly' }, hours: { from: '06:00', until: '07:00' } },
  },
])('it keeps $reason as why a time passed', async (row) => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat({ zone: 'UTC', ...row.schedule });
  await ctx.runAt('2027-06-01T07:20Z');

  const passed = await ctx.readPassed();

  expect(passed).toStrictEqual([
    {
      key: 'garden/water',
      dueAt: '2027-06-01T07:00',
      cameAt: null,
      missed: row.missed,
      reason: row.reason,
    },
  ]);
});

test('it keeps no late time for one that came within a minute', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat({ repeat: { frequency: 'daily', at: ['07:00'] }, zone: 'UTC' });
  await ctx.runAt('2027-06-01T07:01Z');

  expect({ fired: await ctx.readFired(), passed: await ctx.readPassed() }).toStrictEqual({
    fired: ['2027-06-01T07:00'],
    passed: [],
  });
});

test('it passes over a daily time after a day off, brings a single one late, and goes on', async () => {
  const ctx = await setupTest('2027-06-01T02:00Z');

  await ctx.repeat({ repeat: { frequency: 'daily', at: ['03:00'] }, zone: 'UTC' });
  await ctx.remind('2027-06-01T12:00Z');
  await ctx.restart();
  await ctx.runAt('2027-06-01T20:00Z');
  await ctx.runAt('2027-06-02T03:00Z');

  expect({ fired: await ctx.readFired(), passed: await ctx.readPassed() }).toStrictEqual({
    fired: ['2027-06-01T12:00', '2027-06-02T03:00'],
    passed: [
      {
        key: 'garden/prune',
        dueAt: '2027-06-01T12:00',
        cameAt: '2027-06-01T20:00',
        missed: 0,
        reason: null,
      },
      {
        key: 'garden/water',
        dueAt: '2027-06-01T03:00',
        cameAt: null,
        missed: 0,
        reason: 'too-late',
      },
    ],
  });
});

test('it fires once per local date when the zone changes between fires', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();
  await ctx.runAt('2027-06-01T07:00Z');

  ctx.user.zone = 'America/New_York';

  await ctx.runAt('2027-06-01T08:00Z');

  const next = await ctx.readNext(1);

  await ctx.runAt('2027-06-01T13:00Z');
  await ctx.runAt('2027-06-02T13:00Z');

  expect({ next, fired: await ctx.readFired() }).toStrictEqual({
    next: ['2027-06-02T13:00'],
    fired: ['2027-06-01T07:00', '2027-06-02T13:00'],
  });
});

test('it counts no local date that already fired in another zone as missed', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();
  await ctx.runAt('2027-06-01T07:00Z');

  ctx.user.zone = 'America/New_York';

  await ctx.runAt('2027-06-01T08:00Z');
  await ctx.runAt('2027-06-02T13:00Z');

  expect(ctx.missed).toStrictEqual([0, 0]);
});

test('it keeps a skipped local date skipped through 2 changes of zone', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();
  await ctx.skip();

  ctx.user.zone = 'Europe/London';

  await ctx.runAt('2027-06-01T01:00Z');

  ctx.user.zone = 'America/New_York';

  await ctx.runAt('2027-06-01T02:00Z');

  const next = await ctx.readNext(1);

  await ctx.runAt('2027-06-01T13:00Z');
  await ctx.runAt('2027-06-02T13:00Z');

  expect({ next, fired: await ctx.readFired() }).toStrictEqual({
    next: ['2027-06-02T13:00'],
    fired: ['2027-06-02T13:00'],
  });
});

test('it keeps a time that a change of zone brings before the one that was skipped', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  ctx.user.zone = 'America/New_York';

  await ctx.repeat({ repeat: { frequency: 'daily', at: ['09:00', '18:00'] } });
  await ctx.skip();

  ctx.user.zone = 'Asia/Tokyo';

  await ctx.runAt('2027-06-01T00:30Z');

  const next = await ctx.readNext(2);

  expect(next).toStrictEqual(['2027-06-01T09:00', '2027-06-02T00:00']);
});

test('it fires a local date once when it was caught up before the zone changes', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  ctx.user.zone = 'UTC';

  await ctx.repeat();
  await ctx.runAt('2027-06-03T10:00Z');

  ctx.user.zone = 'America/New_York';

  await ctx.runAt('2027-06-03T11:00Z');
  await ctx.runAt('2027-06-03T13:00Z');
  await ctx.runAt('2027-06-04T13:00Z');

  expect({ fired: await ctx.readFired(), missed: ctx.missed }).toStrictEqual({
    fired: ['2027-06-03T09:00', '2027-06-04T13:00'],
    missed: [2, 0],
  });
});

test('it comes at the time the user moved it to, once, when the zone changes before then', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();
  await ctx.postpone('2027-06-01T08:00Z');

  ctx.user.zone = 'America/New_York';

  await ctx.runAt('2027-06-01T07:30Z');

  const next = await ctx.readNext(2);

  await ctx.runAt('2027-06-01T08:00Z');
  await ctx.runAt('2027-06-01T13:00Z');
  await ctx.runAt('2027-06-02T13:00Z');

  expect({ next, fired: await ctx.readFired(), missed: ctx.missed }).toStrictEqual({
    next: ['2027-06-01T08:00', '2027-06-02T13:00'],
    fired: ['2027-06-01T08:00', '2027-06-02T13:00'],
    missed: [0, 0],
  });
});

test('it comes once at a moved time that a change of zone puts after the next one', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  ctx.user.zone = 'America/New_York';

  await ctx.repeat();
  await ctx.postpone('2027-06-02T12:00Z');

  ctx.user.zone = 'Asia/Tokyo';

  const next = await ctx.readNext(2);

  await ctx.runAt('2027-06-02T00:00Z');
  await ctx.runAt('2027-06-02T12:00Z');
  await ctx.runAt('2027-06-03T00:00Z');

  expect({ next, fired: await ctx.readFired(), missed: ctx.missed }).toStrictEqual({
    next: ['2027-06-02T12:00', '2027-06-03T00:00'],
    fired: ['2027-06-02T12:00', '2027-06-03T00:00'],
    missed: [1, 0],
  });
});

test('it comes once for a moved time and the ones after it while nixie was off', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();
  await ctx.postpone('2027-06-01T15:00Z');
  await ctx.runAt('2027-06-03T08:00Z');

  expect({ fired: await ctx.readFired(), missed: ctx.missed }).toStrictEqual({
    fired: ['2027-06-03T07:00'],
    missed: [2],
  });
});

test('it comes at a moved time after days off, when the ones after it are too late', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();
  await ctx.postpone('2027-06-01T15:00Z');
  await ctx.runAt('2027-06-03T22:00Z');

  expect({ fired: await ctx.readFired(), missed: ctx.missed }).toStrictEqual({
    fired: ['2027-06-01T15:00'],
    missed: [2],
  });
});

test('it tries the same time again when its feature fails, and goes on after it', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();

  ctx.script.answer = () => Promise.reject(new Error('not now'));

  await ctx.runAt('2027-06-01T07:00Z');

  ctx.script.answer = recordDelivery;

  await ctx.runAt('2027-06-01T07:05Z');
  await ctx.runAt('2027-06-02T07:00Z');

  expect({ fired: await ctx.readFired(), keys: ctx.keys }).toStrictEqual({
    fired: ['2027-06-01T07:00', '2027-06-02T07:00'],
    keys: ['garden/water', 'garden/water', 'garden/water'],
  });
});

test('it refuses to forget a repeat and delivers its next time under the repeat key after restart', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();

  const result = await ctx.forgetRepeat();

  await ctx.restart();
  await ctx.runAt('2027-06-01T07:00Z');

  expect({ result, keys: ctx.keys, next: await ctx.readNext(1) }).toStrictEqual({
    result: {
      kind: 'refused',
      actionID: expect.any(String),
      sentence: expect.any(String),
      refusal: {
        code: 'never-forgotten',
        subject: { type: 'timers.repeat', id: 'garden/water' },
        endedBy: 'timers',
      },
    },
    keys: ['garden/water'],
    next: ['2027-06-02T07:00'],
  });
});

test('it refuses to forget the armed time and lets its feature cancel the repeat after restart', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();

  const id = await ctx.readArmedKey();
  const result = await ctx.forgetTimer(id);

  await ctx.restart();

  const next = await ctx.readNext(1);
  const cancelled = await ctx.cancel();

  await ctx.runAt('2027-06-01T07:00Z');

  expect({ result, next, cancelled, fired: await ctx.readFired() }).toStrictEqual({
    result: {
      kind: 'refused',
      actionID: expect.any(String),
      sentence: expect.any(String),
      refusal: {
        code: 'never-forgotten',
        subject: { type: 'timers.timer', id },
        endedBy: 'timers',
      },
    },
    next: ['2027-06-01T07:00'],
    cancelled: { kind: 'cancelled' },
    fired: [],
  });
});

test('it stops when it is cancelled', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat();
  await ctx.cancel();
  await ctx.runAt('2027-06-01T07:00Z');

  const fired = await ctx.readFired();

  expect(fired).toStrictEqual([]);
});

test('it continues when an independent item is forgotten', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.writeDelivery('bed-1');
  await ctx.repeat();

  const forgotten = await ctx.forgetBed();

  await ctx.runAt('2027-06-01T07:00Z');

  expect(forgotten).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { erasedEvents: 1 },
    sources: [],
    changed: expect.any(String),
  });

  expect({ fired: await ctx.readFired(), next: await ctx.readNext(1) }).toStrictEqual({
    fired: ['2027-06-01T07:00'],
    next: ['2027-06-02T07:00'],
  });
});

test('it ends when its schedule has no time left', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  const set = await ctx.repeat({
    repeat: { frequency: 'yearly', byMonth: [2], byMonthDay: [30], at: ['09:00'] },
  });

  expect({ set, next: await ctx.readNext(3) }).toStrictEqual({ set: { nextAtMs: null }, next: [] });
});

test('it brings one time for all that came while its feature failed', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat({ repeat: { frequency: 'hourly' } });

  ctx.script.answer = () => Promise.reject(new Error('the hose burst'));

  await ctx.runAt('2027-06-01T01:00Z');
  await ctx.runAt('2027-06-01T02:00Z');
  await ctx.runAt('2027-06-01T03:00Z');

  ctx.script.answer = recordDelivery;

  await ctx.runAt('2027-06-01T03:20Z');
  await ctx.runAt('2027-06-01T04:00Z');

  expect({ fired: await ctx.readFired(), missed: ctx.missed.slice(-2) }).toStrictEqual({
    fired: ['2027-06-01T03:00', '2027-06-01T04:00'],
    missed: [2, 0],
  });
});

test('it passes over a time once its feature failed for more than half the interval', async () => {
  const ctx = await setupTest('2027-06-01T00:00Z');

  await ctx.repeat({ repeat: { frequency: 'hourly' } });

  ctx.script.answer = () => Promise.reject(new Error('the hose burst'));

  await ctx.runAt('2027-06-01T01:00Z');

  ctx.script.answer = recordDelivery;

  await ctx.runAt('2027-06-01T01:31Z');
  await ctx.runAt('2027-06-01T02:00Z');

  const fired = await ctx.readFired();

  expect(fired).toStrictEqual(['2027-06-01T02:00']);
});

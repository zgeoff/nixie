import { expect, test } from 'bun:test';
import { seedDamagedPayload } from '@heynixie/events/test-utils';
import { startTestHost } from '@heynixie/kernel/test-utils';
import invariant from 'tiny-invariant';
import { createTimerParts } from '../create-timer-parts.ts';
import type { RepeatSchedule } from '../schedule/types.ts';
import { buildGardenFeature, recordDelivery } from '../test-utils/build-garden-feature.ts';

async function setupTest(startAt: string) {
  const user = { zone: 'Asia/Tokyo', isZoneBroken: false };
  const garden = buildGardenFeature();

  const scheduled = createTimerParts({
    handlers: {
      garden: garden.handler((tx, due) =>
        recordDelivery(tx, { ...due, key: `${due.key}/${String(due.dueAtMs)}` }),
      ),
    },
    readZone: () =>
      user.isZoneBroken
        ? Promise.reject(new Error('the zone is away'))
        : Promise.resolve(user.zone),
  });

  const host = await startTestHost({
    features: [scheduled.feature, garden.feature],
    startMs: Date.parse(startAt),
  });

  const repeat = (key: string, more: Partial<RepeatSchedule> = {}) =>
    host.write(scheduled.feature, (tx) =>
      scheduled.timers.repeat(tx.wired, {
        key: `garden/${key}`,
        topic: 'garden',
        schedule: {
          repeat: { frequency: 'daily', at: ['09:00'] },
          zone: 'owner',
          catchUp: 'once',
          ...more,
        },
        payload: {},
      }),
    );

  return {
    user,
    repeat,
    isSameSchedule: (key: string, schedule: RepeatSchedule) =>
      host.read(scheduled.feature, (tx) =>
        scheduled.timers.isSameSchedule(tx.wired, `garden/${key}`, schedule),
      ),
    skip: (key: string) =>
      host.write(scheduled.feature, (tx) => scheduled.timers.skip(tx.wired, `garden/${key}`)),
    postpone: (key: string, until: string) =>
      host.write(scheduled.feature, (tx) =>
        scheduled.timers.postpone(tx.wired, `garden/${key}`, Date.parse(until)),
      ),

    // Leaves the schedule under a key where no read can open it.
    damage: async (key: string) => {
      const row = await host.read(scheduled.feature, (tx) =>
        tx.db
          .selectFrom('timers_repeats')
          .select('set_event_id')
          .where('key', '=', `garden/${key}`)
          .executeTakeFirst(),
      );

      invariant(row !== undefined, 'the repeat was set');

      await seedDamagedPayload(host.store, row.set_event_id);
    },

    // Moves the clock to a moment and lets the timers worker look, whether or not its round fails.
    runAt: async (at: string) => {
      host.clock.advance(Date.parse(at) - host.clock.now());

      const [round] = await Promise.allSettled([host.runWorker('timers.due-timers')]);

      return round.status;
    },
    readArmed: async () => {
      const rows = await host.read(scheduled.feature, (tx) =>
        tx.db
          .selectFrom('timers_repeats')
          .select(['key', 'slot_ms', 'zone'])
          .orderBy('key')
          .execute(),
      );

      return rows.map(
        (row) =>
          `${row.key} ${row.zone ?? 'own'} ${new Date(row.slot_ms ?? 0).toISOString().slice(0, 16)}`,
      );
    },
    nextLookMs: () => host.runWorker('timers.due-timers'),
    readFired: async () => {
      const rows = await host.read(garden.feature, (tx) => garden.readDeliveries(tx));

      return rows.map((row) => row.key.replace(/\/\d+$/u, ''));
    },
  };
}

test('it moves the other schedules and brings what is due beside one that is damaged', async () => {
  const ctx = await setupTest('2027-06-01T00:30Z');

  await ctx.repeat('beans');
  await ctx.repeat('apples');
  await ctx.repeat('roses', { repeat: { frequency: 'daily', at: ['03:00'] }, zone: 'UTC' });
  await ctx.damage('apples');

  ctx.user.zone = 'Europe/Lisbon';

  await ctx.runAt('2027-06-01T03:00Z');

  expect({ fired: await ctx.readFired(), armed: await ctx.readArmed() }).toStrictEqual({
    fired: ['garden/roses'],
    armed: [
      'garden/apples Asia/Tokyo 2027-06-02T00:00',
      'garden/beans Europe/Lisbon 2027-06-01T08:00',
      'garden/roses own 2027-06-02T03:00',
    ],
  });
});

test('it brings no local date again that came before the zone moved, beside one that is damaged', async () => {
  const ctx = await setupTest('2027-05-31T23:00Z');

  await ctx.repeat('beans');
  await ctx.repeat('apples');
  await ctx.damage('apples');
  await ctx.runAt('2027-06-01T00:00Z');

  ctx.user.zone = 'Europe/Lisbon';

  await ctx.runAt('2027-06-01T07:30Z');
  await ctx.runAt('2027-06-01T08:00Z');

  const onTheDay = await ctx.readFired();

  await ctx.runAt('2027-06-02T08:00Z');

  expect({ onTheDay, fired: await ctx.readFired(), armed: await ctx.readArmed() }).toStrictEqual({
    onTheDay: ['garden/beans'],
    fired: ['garden/beans', 'garden/beans'],
    armed: [
      'garden/apples Asia/Tokyo 2027-06-01T00:00',
      'garden/beans Europe/Lisbon 2027-06-03T08:00',
    ],
  });
});

test('it brings a due time and arms the next in the last zone while the zone cannot be read', async () => {
  const ctx = await setupTest('2027-06-01T00:30Z');

  await ctx.repeat('beans');

  ctx.user.isZoneBroken = true;

  await ctx.runAt('2027-06-02T00:00Z');

  expect({ fired: await ctx.readFired(), armed: await ctx.readArmed() }).toStrictEqual({
    fired: ['garden/beans'],
    armed: ['garden/beans Asia/Tokyo 2027-06-03T00:00'],
  });
});

test('it tries a schedule that could not move again a minute later, and moves it once it can', async () => {
  const ctx = await setupTest('2027-06-01T00:30Z');

  await ctx.repeat('beans');
  await ctx.damage('beans');

  ctx.user.zone = 'Europe/Lisbon';

  const failed = await ctx.nextLookMs();

  await ctx.repeat('beans');

  const armed = await ctx.readArmed();

  expect({ failed, armed }).toStrictEqual({
    failed: Date.parse('2027-06-01T00:31Z'),
    armed: ['garden/beans Europe/Lisbon 2027-06-01T08:00'],
  });
});

test('it leaves a time the user moved where they put it when the zone changes', async () => {
  const ctx = await setupTest('2027-06-01T00:30Z');

  await ctx.repeat('beans');
  await ctx.postpone('beans', '2027-06-02T02:00Z');

  ctx.user.zone = 'Europe/Lisbon';

  await ctx.runAt('2027-06-02T02:00Z');

  expect({ fired: await ctx.readFired(), armed: await ctx.readArmed() }).toStrictEqual({
    fired: ['garden/beans'],
    armed: ['garden/beans Europe/Lisbon 2027-06-03T08:00'],
  });
});

test('it drops a postponed start that is still tomorrow in the new zone', async () => {
  const ctx = await setupTest('2027-06-01T00:30Z');

  const schedule = {
    repeat: { frequency: 'daily', at: ['19:00'] },
    zone: 'owner',
    catchUp: 'once',
  } as const;

  await ctx.repeat('beans', { repeat: { ...schedule.repeat, starts: '2027-06-01' } });
  await ctx.postpone('beans', '2027-06-01T12:00Z');

  ctx.user.zone = 'America/Los_Angeles';

  const same = await ctx.isSameSchedule('beans', schedule);
  const set = await ctx.repeat('beans', schedule);

  expect({ same, set }).toStrictEqual({
    same: false,
    set: { nextAtMs: Date.parse('2027-06-01T02:00Z') },
  });
});

test.each<['repeat' | 'skip' | 'postpone']>([['repeat'], ['skip'], ['postpone']])(
  "it refuses a %s of a time in the user's zone while that zone cannot be read",
  async (change) => {
    const ctx = await setupTest('2027-06-01T00:30Z');

    await ctx.repeat('beans');

    ctx.user.isZoneBroken = true;

    const changes = {
      repeat: () => ctx.repeat('roses'),
      skip: () => ctx.skip('beans'),
      postpone: () => ctx.postpone('beans', '2027-06-02T02:00Z'),
    };

    await expect(changes[change]()).rejects.toThrow('the zone is away');
  },
);

test('it brings a schedule with a zone of its own at the time there, wherever the user is', async () => {
  const ctx = await setupTest('2027-06-01T00:30Z');

  await ctx.repeat('beans', { zone: 'Europe/Berlin' });

  ctx.user.zone = 'Europe/Lisbon';

  await ctx.runAt('2027-06-01T07:00Z');

  expect({ fired: await ctx.readFired(), armed: await ctx.readArmed() }).toStrictEqual({
    fired: ['garden/beans'],
    armed: ['garden/beans own 2027-06-02T07:00'],
  });
});

test('it goes on with an hourly schedule in a zone where the day it was set is still to come', async () => {
  const ctx = await setupTest('2027-06-01T00:30Z');

  await ctx.repeat('beans', { repeat: { frequency: 'hourly' } });

  ctx.user.zone = 'America/Los_Angeles';

  await ctx.runAt('2027-06-01T00:40Z');

  const armed = await ctx.readArmed();

  expect(armed).toStrictEqual(['garden/beans America/Los_Angeles 2027-06-01T01:00']);
});

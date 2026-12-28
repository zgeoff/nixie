import { expect, test } from 'bun:test';
import { buildSchedule } from '../test-utils/build-schedule.ts';
import { pickNextFire } from './pick-next-fire.ts';
import type { Schedule } from './types.ts';

function setupTest() {
  return {
    // the fires that follow a watermark, each one taking the watermark of the one before
    readFires: (schedule: Schedule, startMs: number, zone: string, count: number) => {
      const fires: { scheduledFor: number; dedupeKey: string }[] = [];
      let afterMs = startMs;

      for (let index = 0; index < count; index += 1) {
        const fire = pickNextFire('water-the-tomatoes', schedule, afterMs, zone);

        if (fire === null) {
          break;
        }

        fires.push({ scheduledFor: fire.scheduledFor, dedupeKey: fire.dedupeKey });

        afterMs = fire.scheduledFor;
      }

      return fires;
    },

    countFiresBetween: (schedule: Schedule, fromMs: number, untilMs: number, zone: string) => {
      let count = 0;
      let afterMs = fromMs - 1;

      for (;;) {
        const fire = pickNextFire('water-the-tomatoes', schedule, afterMs, zone);

        if (fire === null || fire.scheduledFor >= untilMs) {
          return count;
        }

        count += 1;
        afterMs = fire.scheduledFor;
      }
    },
  };
}

test('it gives the next Friday slot of a weekly schedule in the zone', () => {
  const fire = pickNextFire(
    'water-the-tomatoes',
    buildSchedule({ repeat: { frequency: 'weekly', byDay: ['fri'], at: ['08:00'] } }),
    1_804_194_000_000,
    'Australia/Sydney',
  );

  expect(fire).toStrictEqual({
    scheduledFor: 1_804_798_800_000,
    dedupeKey: 'water-the-tomatoes|2027-03-12T08:00',
  });
});

test('it fires once per local day across a spring gap that skips the slot', () => {
  const ctx = setupTest();

  const fires = ctx.readFires(
    buildSchedule({ repeat: { frequency: 'daily', at: ['02:30'] } }),
    Date.parse('2026-10-02T00:00:00Z'),
    'Australia/Sydney',
    4,
  );

  expect(fires).toStrictEqual([
    {
      scheduledFor: Date.parse('2026-10-02T16:30:00Z'),
      dedupeKey: 'water-the-tomatoes|2026-10-03T02:30',
    },
    {
      scheduledFor: Date.parse('2026-10-03T16:00:00Z'),
      dedupeKey: 'water-the-tomatoes|2026-10-04T02:30',
    },
    {
      scheduledFor: Date.parse('2026-10-04T15:30:00Z'),
      dedupeKey: 'water-the-tomatoes|2026-10-05T02:30',
    },
    {
      scheduledFor: Date.parse('2026-10-05T15:30:00Z'),
      dedupeKey: 'water-the-tomatoes|2026-10-06T02:30',
    },
  ]);
});

test('it fires once per local day across an autumn repeat, at the first of the 2 times', () => {
  const ctx = setupTest();

  const fires = ctx.readFires(
    buildSchedule({ repeat: { frequency: 'daily', at: ['02:30'] } }),
    Date.parse('2026-04-03T00:00:00Z'),
    'Australia/Sydney',
    3,
  );

  expect(fires).toStrictEqual([
    {
      scheduledFor: Date.parse('2026-04-03T15:30:00Z'),
      dedupeKey: 'water-the-tomatoes|2026-04-04T02:30',
    },
    {
      scheduledFor: Date.parse('2026-04-04T15:30:00Z'),
      dedupeKey: 'water-the-tomatoes|2026-04-05T02:30',
    },
    {
      scheduledFor: Date.parse('2026-04-05T16:30:00Z'),
      dedupeKey: 'water-the-tomatoes|2026-04-06T02:30',
    },
  ]);
});

test('it fires 25 times on the day the clock goes back for an hour schedule', () => {
  const ctx = setupTest();

  const count = ctx.countFiresBetween(
    buildSchedule({ repeat: { frequency: 'hourly' } }),
    Date.parse('2026-04-04T13:00:00Z'),
    Date.parse('2026-04-05T14:00:00Z'),
    'Australia/Sydney',
  );

  expect(count).toBe(25);
});

test('it fires 23 times on the day the clock goes forward for an hour schedule', () => {
  const ctx = setupTest();

  const count = ctx.countFiresBetween(
    buildSchedule({ repeat: { frequency: 'hourly' } }),
    Date.parse('2026-10-03T14:00:00Z'),
    Date.parse('2026-10-04T13:00:00Z'),
    'Australia/Sydney',
  );

  expect(count).toBe(23);
});

test('it fires an hour schedule on the half hour of a zone with a half-hour offset', () => {
  const fire = pickNextFire(
    'water-the-tomatoes',
    buildSchedule({ repeat: { frequency: 'hourly' } }),
    Date.parse('2027-03-09T03:00:00Z'),
    'Asia/Kolkata',
  );

  expect(fire?.scheduledFor).toBe(Date.parse('2027-03-09T03:30:00Z'));
});

test('it fires once per local date when the zone changes between fires', () => {
  const schedule = buildSchedule({ repeat: { frequency: 'daily', at: ['08:00'] } });

  const taken = new Set<string>();

  const keys: string[] = [];
  let afterMs = Date.parse('2027-03-09T00:00:00Z');

  for (let index = 0; index < 6; index += 1) {
    const zone = index < 3 ? 'Australia/Sydney' : 'Europe/Lisbon';
    const fire = pickNextFire('water-the-tomatoes', schedule, afterMs, zone);

    afterMs = fire?.scheduledFor ?? afterMs;

    if (fire !== null && !taken.has(fire.dedupeKey)) {
      taken.add(fire.dedupeKey);
      keys.push(fire.dedupeKey);
    }
  }

  expect(keys).toStrictEqual([
    'water-the-tomatoes|2027-03-10T08:00',
    'water-the-tomatoes|2027-03-11T08:00',
    'water-the-tomatoes|2027-03-12T08:00',
    'water-the-tomatoes|2027-03-13T08:00',
    'water-the-tomatoes|2027-03-14T08:00',
  ]);
});

test('it keys a minutes fire by its UTC instant', () => {
  const fire = pickNextFire(
    'water-the-tomatoes',
    buildSchedule({ repeat: { frequency: 'minutely', interval: 5 } }),
    Date.parse('2027-03-09T03:02:00Z'),
    'Australia/Sydney',
  );

  expect(fire?.dedupeKey).toBe('water-the-tomatoes|2027-03-09T03:05:00.000Z');
});

test.each([
  [{ frequency: 'daily', interval: 3, starts: '2027-03-01', at: ['08:00'] }, '2027-03-10T08:00'],
  [
    { frequency: 'daily', byDay: ['mon', 'tue', 'wed', 'thu', 'fri'], at: ['08:00'] },
    '2027-03-09T08:00',
  ],
  [{ frequency: 'weekly', starts: '2027-03-10', at: ['08:00'] }, '2027-03-10T08:00'],
  [{ frequency: 'monthly', byDay: [{ day: 'tue', nth: 2 }], at: ['09:00'] }, '2027-03-09T09:00'],
  [
    { frequency: 'monthly', byDay: ['mon', 'tue', 'wed', 'thu', 'fri'], at: ['08:00'] },
    '2027-03-09T08:00',
  ],
  [{ frequency: 'monthly', byDay: ['mon'], byMonthDay: [1], at: ['09:00'] }, '2027-11-01T09:00'],
  [
    { frequency: 'monthly', starts: '2027-04-01', byMonthDay: [30, 31], at: ['09:00'] },
    '2027-04-30T09:00',
  ],
  [{ frequency: 'monthly', byMonthDay: [1, -1], at: ['09:00'] }, '2027-03-31T09:00'],
  [{ frequency: 'monthly', starts: '2027-01-31', at: ['09:00'] }, '2027-03-31T09:00'],
  [{ frequency: 'yearly', starts: '2027-03-14', at: ['08:00'] }, '2027-03-14T08:00'],
  [{ frequency: 'yearly', byMonth: [3, 9], byMonthDay: [15], at: ['08:00'] }, '2027-03-15T08:00'],
])('it gives the next time of %j as %s', (repeat, localTime) => {
  const ctx = setupTest();

  // 11:00 on Monday 8 March in Sydney.
  const [fire] = ctx.readFires(
    buildSchedule({ repeat }),
    Date.parse('2027-03-08T00:00:00Z'),
    'Australia/Sydney',
    1,
  );

  expect(fire?.dedupeKey).toBe(`water-the-tomatoes|${localTime}`);
});

test.each([
  [{ frequency: 'hourly' }, 'Australia/Sydney', '2027-02-28T13:00:00.000Z'],
  [{ frequency: 'hourly', interval: 2 }, 'Australia/Sydney', '2027-02-28T13:00:00.000Z'],
  [{ frequency: 'minutely', interval: 30 }, 'UTC', '2027-03-01T00:00:00.000Z'],
])('it gives no time of %j in %s before midnight on its start date', (repeat, zone, first) => {
  const ctx = setupTest();

  const [fire] = ctx.readFires(
    buildSchedule({ repeat: { ...repeat, starts: '2027-03-01' } }),
    Date.parse('2027-01-10T10:20:00Z'),
    zone,
    1,
  );

  expect(fire).toStrictEqual({
    scheduledFor: Date.parse(first),
    dedupeKey: `water-the-tomatoes|${first}`,
  });
});

test('it gives the next hour of an hourly schedule whose start date is over', () => {
  const ctx = setupTest();

  const [fire] = ctx.readFires(
    buildSchedule({ repeat: { frequency: 'hourly', starts: '2027-03-01' } }),
    Date.parse('2027-03-09T10:20:00Z'),
    'UTC',
    1,
  );

  expect(fire).toStrictEqual({
    scheduledFor: Date.parse('2027-03-09T11:00:00Z'),
    dedupeKey: 'water-the-tomatoes|2027-03-09T11:00:00.000Z',
  });
});

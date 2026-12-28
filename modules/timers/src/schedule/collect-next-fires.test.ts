import { expect, test } from 'bun:test';
import { buildSchedule } from '../test-utils/build-schedule.ts';
import { collectNextFires } from './collect-next-fires.ts';
import { pickNextFire } from './pick-next-fire.ts';

function setupTest() {
  return {
    collect: (schedule: Record<string, unknown>, afterIso: string, zone: string, count: number) =>
      collectNextFires('water-the-tomatoes', buildSchedule(schedule), {
        afterMs: Date.parse(afterIso),
        zone,
        count,
      }).map((fire) => new Date(fire.scheduledFor).toISOString()),
  };
}

test.each([
  {
    name: 'London skips an hour',
    schedule: {
      repeat: { frequency: 'daily', at: ['02:00', '01:30', '01:15'] },
      zone: 'Europe/London',
    },
    after: '2026-03-28T00:00:00Z',
    expected: [
      ['2026-03-28T01:15:00.000Z', 'bell|2026-03-28T01:15'],
      ['2026-03-28T01:30:00.000Z', 'bell|2026-03-28T01:30'],
      ['2026-03-28T02:00:00.000Z', 'bell|2026-03-28T02:00'],
      ['2026-03-29T01:00:00.000Z', 'bell|2026-03-29T01:15'],
    ],
  },
  {
    name: 'London repeats an hour',
    schedule: { repeat: { frequency: 'daily', at: ['01:30'] }, zone: 'Europe/London' },
    after: '2026-10-24T00:00:00Z',
    expected: [
      ['2026-10-24T00:30:00.000Z', 'bell|2026-10-24T01:30'],
      ['2026-10-25T00:30:00.000Z', 'bell|2026-10-25T01:30'],
      ['2026-10-26T01:30:00.000Z', 'bell|2026-10-26T01:30'],
      ['2026-10-27T01:30:00.000Z', 'bell|2026-10-27T01:30'],
    ],
  },
  {
    name: 'Lord Howe skips half an hour',
    schedule: { repeat: { frequency: 'daily', at: ['02:15'] }, zone: 'Australia/Lord_Howe' },
    after: '2026-10-02T00:00:00Z',
    expected: [
      ['2026-10-02T15:45:00.000Z', 'bell|2026-10-03T02:15'],
      ['2026-10-03T15:30:00.000Z', 'bell|2026-10-04T02:15'],
      ['2026-10-04T15:15:00.000Z', 'bell|2026-10-05T02:15'],
      ['2026-10-05T15:15:00.000Z', 'bell|2026-10-06T02:15'],
    ],
  },
  {
    name: 'Lord Howe repeats half an hour',
    schedule: { repeat: { frequency: 'daily', at: ['01:45'] }, zone: 'Australia/Lord_Howe' },
    after: '2026-04-03T00:00:00Z',
    expected: [
      ['2026-04-03T14:45:00.000Z', 'bell|2026-04-04T01:45'],
      ['2026-04-04T14:45:00.000Z', 'bell|2026-04-05T01:45'],
      ['2026-04-05T15:15:00.000Z', 'bell|2026-04-06T01:45'],
      ['2026-04-06T15:15:00.000Z', 'bell|2026-04-07T01:45'],
    ],
  },
  {
    name: 'Apia skips a day',
    schedule: { repeat: { frequency: 'daily', at: ['00:00', '09:00'] }, zone: 'Pacific/Apia' },
    after: '2011-12-29T00:00:00Z',
    expected: [
      ['2011-12-29T10:00:00.000Z', 'bell|2011-12-29T00:00'],
      ['2011-12-29T19:00:00.000Z', 'bell|2011-12-29T09:00'],
      ['2011-12-30T10:00:00.000Z', 'bell|2011-12-30T00:00'],
      ['2011-12-30T19:00:00.000Z', 'bell|2011-12-31T09:00'],
    ],
  },
  {
    name: 'minutes cross a gap',
    schedule: { repeat: { frequency: 'minutely', interval: 30 }, zone: 'Europe/London' },
    after: '2026-03-29T00:00:00Z',
    expected: [
      ['2026-03-29T00:30:00.000Z', 'bell|2026-03-29T00:30:00.000Z'],
      ['2026-03-29T01:00:00.000Z', 'bell|2026-03-29T01:00:00.000Z'],
      ['2026-03-29T01:30:00.000Z', 'bell|2026-03-29T01:30:00.000Z'],
      ['2026-03-29T02:00:00.000Z', 'bell|2026-03-29T02:00:00.000Z'],
    ],
  },
  {
    name: 'hours cross a fold',
    schedule: { repeat: { frequency: 'hourly' }, zone: 'Europe/London' },
    after: '2026-10-25T00:00:00Z',
    expected: [
      ['2026-10-25T01:00:00.000Z', 'bell|2026-10-25T01:00:00.000Z'],
      ['2026-10-25T02:00:00.000Z', 'bell|2026-10-25T02:00:00.000Z'],
      ['2026-10-25T03:00:00.000Z', 'bell|2026-10-25T03:00:00.000Z'],
      ['2026-10-25T04:00:00.000Z', 'bell|2026-10-25T04:00:00.000Z'],
    ],
  },
  {
    name: 'the clock returns to the allowed minutes',
    schedule: {
      repeat: { frequency: 'minutely', interval: 15, starts: '2026-11-01' },
      zone: 'America/New_York',
      hours: { from: '01:00', until: '01:30' },
    },
    after: '2026-11-01T05:15:00Z',
    expected: [
      ['2026-11-01T05:30:00.000Z', 'bell|2026-11-01T05:30:00.000Z'],
      ['2026-11-01T06:00:00.000Z', 'bell|2026-11-01T06:00:00.000Z'],
      ['2026-11-01T06:15:00.000Z', 'bell|2026-11-01T06:15:00.000Z'],
      ['2026-11-01T06:30:00.000Z', 'bell|2026-11-01T06:30:00.000Z'],
    ],
  },
  {
    name: 'weekly times outside hours',
    schedule: {
      repeat: {
        frequency: 'weekly',
        at: ['20:00', '11:00', '09:00'],
        starts: '2026-04-01',
        byDay: ['thu', 'mon'],
      },
      zone: 'UTC',
      hours: { from: '10:00', until: '18:00' },
    },
    after: '2026-03-01T00:00:00Z',
    expected: [
      ['2026-04-02T11:00:00.000Z', 'bell|2026-04-02T11:00'],
      ['2026-04-06T11:00:00.000Z', 'bell|2026-04-06T11:00'],
      ['2026-04-09T11:00:00.000Z', 'bell|2026-04-09T11:00'],
      ['2026-04-13T11:00:00.000Z', 'bell|2026-04-13T11:00'],
    ],
  },
  {
    name: 'second Tuesday',
    schedule: {
      repeat: { frequency: 'monthly', byDay: [{ day: 'tue', nth: 2 }], starts: '2025-01-01' },
      zone: 'UTC',
    },
    after: '2026-03-01T00:00:00Z',
    expected: [
      ['2026-03-10T00:00:00.000Z', 'bell|2026-03-10T00:00'],
      ['2026-04-14T00:00:00.000Z', 'bell|2026-04-14T00:00'],
      ['2026-05-12T00:00:00.000Z', 'bell|2026-05-12T00:00'],
      ['2026-06-09T00:00:00.000Z', 'bell|2026-06-09T00:00'],
    ],
  },
  {
    name: 'months with a 31st',
    schedule: { repeat: { frequency: 'monthly', byMonthDay: [31] }, zone: 'UTC' },
    after: '2026-03-01T00:00:00Z',
    expected: [
      ['2026-03-31T00:00:00.000Z', 'bell|2026-03-31T00:00'],
      ['2026-05-31T00:00:00.000Z', 'bell|2026-05-31T00:00'],
      ['2026-07-31T00:00:00.000Z', 'bell|2026-07-31T00:00'],
      ['2026-08-31T00:00:00.000Z', 'bell|2026-08-31T00:00'],
    ],
  },
  {
    name: 'last day',
    schedule: { repeat: { frequency: 'monthly', byMonthDay: [-1] }, zone: 'UTC' },
    after: '2026-01-01T00:00:00Z',
    expected: [
      ['2026-01-31T00:00:00.000Z', 'bell|2026-01-31T00:00'],
      ['2026-02-28T00:00:00.000Z', 'bell|2026-02-28T00:00'],
      ['2026-03-31T00:00:00.000Z', 'bell|2026-03-31T00:00'],
      ['2026-04-30T00:00:00.000Z', 'bell|2026-04-30T00:00'],
    ],
  },
  {
    name: 'leap years',
    schedule: { repeat: { frequency: 'yearly', byMonth: [2], byMonthDay: [29] }, zone: 'UTC' },
    after: '2026-01-01T00:00:00Z',
    expected: [
      ['2028-02-29T00:00:00.000Z', 'bell|2028-02-29T00:00'],
      ['2032-02-29T00:00:00.000Z', 'bell|2032-02-29T00:00'],
      ['2036-02-29T00:00:00.000Z', 'bell|2036-02-29T00:00'],
      ['2040-02-29T00:00:00.000Z', 'bell|2040-02-29T00:00'],
    ],
  },
  {
    name: 'no matching date',
    schedule: { repeat: { frequency: 'yearly', byMonth: [2], byMonthDay: [30] }, zone: 'UTC' },
    after: '2026-01-01T00:00:00Z',
    expected: [],
  },
])('it keeps the instant and slot when $name', (row) => {
  const schedule = buildSchedule(row.schedule);

  const fires = collectNextFires('bell', schedule, {
    afterMs: Date.parse(row.after),
    zone: row.schedule.zone,
    count: 4,
  });

  const slots: readonly (readonly string[])[] = fires.map((fire) => [
    new Date(fire.scheduledFor).toISOString(),
    fire.dedupeKey,
  ]);

  const first = pickNextFire('bell', schedule, Date.parse(row.after), row.schedule.zone);

  const successive = row.expected
    .slice(0, -1)
    .map(([instant]) => pickNextFire('bell', schedule, Date.parse(instant), row.schedule.zone));

  expect(first).toStrictEqual(fires[0] ?? null);
  expect(slots).toStrictEqual(row.expected);
  expect(successive).toStrictEqual(fires.slice(1));
});

test('it fires hourly only from 09:00 to 17:00 on weekdays, across a night and a weekend', () => {
  const ctx = setupTest();

  const fires = ctx.collect(
    {
      repeat: { frequency: 'hourly', byDay: ['mon', 'tue', 'wed', 'thu', 'fri'] },
      hours: { from: '09:00', until: '17:00' },
      zone: 'UTC',
    },
    '2026-11-20T15:30:00Z',
    'UTC',
    12,
  );

  expect(fires).toStrictEqual([
    '2026-11-20T16:00:00.000Z',
    '2026-11-20T17:00:00.000Z',
    '2026-11-23T09:00:00.000Z',
    '2026-11-23T10:00:00.000Z',
    '2026-11-23T11:00:00.000Z',
    '2026-11-23T12:00:00.000Z',
    '2026-11-23T13:00:00.000Z',
    '2026-11-23T14:00:00.000Z',
    '2026-11-23T15:00:00.000Z',
    '2026-11-23T16:00:00.000Z',
    '2026-11-23T17:00:00.000Z',
    '2026-11-24T09:00:00.000Z',
  ]);
});

test('it fires hourly hours that run past midnight', () => {
  const ctx = setupTest();

  const fires = ctx.collect(
    {
      repeat: { frequency: 'hourly', interval: 2, starts: '2026-11-21' },
      hours: { from: '22:00', until: '02:00' },
      zone: 'UTC',
    },
    '2026-11-21T20:00:00Z',
    'UTC',
    4,
  );

  expect(fires).toStrictEqual([
    '2026-11-21T22:00:00.000Z',
    '2026-11-22T00:00:00.000Z',
    '2026-11-22T02:00:00.000Z',
    '2026-11-22T22:00:00.000Z',
  ]);
});

test('it fires on the last Friday of each month at 17:00', () => {
  const ctx = setupTest();

  const fires = ctx.collect(
    {
      repeat: { frequency: 'monthly', byDay: [{ day: 'fri', nth: -1 }], at: ['17:00'] },
      zone: 'UTC',
    },
    '2026-11-21T00:00:00Z',
    'UTC',
    3,
  );

  expect(fires).toStrictEqual([
    '2026-11-27T17:00:00.000Z',
    '2026-12-25T17:00:00.000Z',
    '2027-01-29T17:00:00.000Z',
  ]);
});

test('it fires every 2 weeks on Monday from a start date', () => {
  const ctx = setupTest();

  const fires = ctx.collect(
    {
      repeat: {
        frequency: 'weekly',
        interval: 2,
        byDay: ['mon'],
        at: ['09:00'],
        starts: '2026-11-09',
      },
      zone: 'UTC',
    },
    '2026-11-10T00:00:00Z',
    'UTC',
    3,
  );

  expect(fires).toStrictEqual([
    '2026-11-23T09:00:00.000Z',
    '2026-12-07T09:00:00.000Z',
    '2026-12-21T09:00:00.000Z',
  ]);
});

test('it fires at several times a day, each in order', () => {
  const ctx = setupTest();

  const fires = ctx.collect(
    { repeat: { frequency: 'daily', at: ['17:00', '09:30'] }, zone: 'UTC' },
    '2026-11-21T00:00:00Z',
    'UTC',
    3,
  );

  expect(fires).toStrictEqual([
    '2026-11-21T09:30:00.000Z',
    '2026-11-21T17:00:00.000Z',
    '2026-11-22T09:30:00.000Z',
  ]);
});

test('it fires a daily 02:30 at the first instant after the gap on a spring-forward day', () => {
  const ctx = setupTest();

  const fires = ctx.collect(
    { repeat: { frequency: 'daily', at: ['02:30'] }, zone: 'Australia/Sydney' },
    '2026-10-03T00:00:00Z',
    'Australia/Sydney',
    3,
  );

  // Sydney's clocks jump from 02:00 to 03:00 on 4 Oct 2026, so 02:30 does not exist that day
  expect(fires).toStrictEqual([
    '2026-10-03T16:00:00.000Z',
    '2026-10-04T15:30:00.000Z',
    '2026-10-05T15:30:00.000Z',
  ]);
});

test('it fires a daily 02:30 once, at the first of the two, on a fall-back day', () => {
  const ctx = setupTest();

  const fires = ctx.collect(
    { repeat: { frequency: 'daily', at: ['02:30'] }, zone: 'Australia/Sydney' },
    '2027-04-02T20:00:00Z',
    'Australia/Sydney',
    3,
  );

  // Sydney's clocks go from 03:00 back to 02:00 on 4 Apr 2027, so 02:30 shows twice
  expect(fires).toStrictEqual([
    '2027-04-03T15:30:00.000Z',
    '2027-04-04T16:30:00.000Z',
    '2027-04-05T16:30:00.000Z',
  ]);
});

test('it fires a monthly schedule on the 31st only in the months that have one', () => {
  const ctx = setupTest();

  const fires = ctx.collect(
    { repeat: { frequency: 'monthly', byMonthDay: [31], at: ['08:00'] }, zone: 'UTC' },
    '2026-11-21T00:00:00Z',
    'UTC',
    3,
  );

  expect(fires).toStrictEqual([
    '2026-12-31T08:00:00.000Z',
    '2027-01-31T08:00:00.000Z',
    '2027-03-31T08:00:00.000Z',
  ]);
});

test('it gives no fire for a day that never exists', () => {
  const ctx = setupTest();

  const fires = ctx.collect(
    {
      repeat: { frequency: 'yearly', byMonth: [2], byMonthDay: [30], at: ['08:00'] },
      zone: 'UTC',
    },
    '2026-11-21T00:00:00Z',
    'UTC',
    3,
  );

  expect(fires).toStrictEqual([]);
});

test('it fires every 15 minutes from the start of the start date', () => {
  const ctx = setupTest();

  const fires = ctx.collect(
    { repeat: { frequency: 'minutely', interval: 15, starts: '2026-11-21' }, zone: 'UTC' },
    '2026-11-21T10:07:00Z',
    'UTC',
    2,
  );

  expect(fires).toStrictEqual(['2026-11-21T10:15:00.000Z', '2026-11-21T10:30:00.000Z']);
});

test('it continues from the returned instant when Date.UTC maps year 99 to 1999', () => {
  const schedule = buildSchedule({
    repeat: { frequency: 'daily', starts: '0099-12-31', at: ['12:00'] },
    zone: 'UTC',
  });

  expect(
    collectNextFires('bell', schedule, {
      zone: 'UTC',
      count: 2,
      afterMs: Date.parse('0100-01-01T00:00:00Z'),
    }),
  ).toStrictEqual([
    { scheduledFor: Date.parse('1999-12-31T12:00:00Z'), dedupeKey: 'bell|99-12-31T12:00' },
    { scheduledFor: Date.parse('2000-01-01T12:00:00Z'), dedupeKey: 'bell|2000-01-01T12:00' },
  ]);
});

test('it gives no slots for a count of NaN', () => {
  const schedule = buildSchedule({ repeat: { frequency: 'hourly' } });

  expect(
    collectNextFires('bell', schedule, { zone: 'UTC', count: Number.NaN, afterMs: 0 }),
  ).toStrictEqual([]);
});

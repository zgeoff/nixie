import { expect, test } from 'bun:test';
import { buildTrigger } from '../test-utils/build-trigger.ts';
import { pickDueFire } from './pick-due-fire.ts';

function setupTest() {
  return {
    pick: (trigger: unknown, after: string, now: string, lastMessageAt: string | null = null) =>
      pickDueFire({
        jobID: 'water-the-tomatoes',
        trigger: buildTrigger(trigger),
        afterMs: Date.parse(after),
        zone: 'UTC',
        nowMs: Date.parse(now),
        lastMessageAtMs: lastMessageAt === null ? null : Date.parse(lastMessageAt),
      }),
  };
}

test.each([
  [
    'a slot not yet due',
    { schedule: { repeat: { frequency: 'minutely', interval: 5 } } },
    '2027-03-09T12:00:00Z',
    '2027-03-09T12:04:59Z',
    null,
  ],
  [
    'a slot on time',
    { schedule: { repeat: { frequency: 'minutely', interval: 5 } } },
    '2027-03-09T12:00:00Z',
    '2027-03-09T12:05:30Z',
    { scheduledFor: '2027-03-09T12:05:00.000Z', skip: null },
  ],
  [
    'a catch-up within half the interval',
    { schedule: { repeat: { frequency: 'minutely', interval: 5 } } },
    '2027-03-09T12:00:00Z',
    '2027-03-09T12:07:30Z',
    { scheduledFor: '2027-03-09T12:05:00.000Z', skip: null },
  ],
  [
    'a slot beyond half the interval',
    { schedule: { repeat: { frequency: 'minutely', interval: 5 } } },
    '2027-03-09T12:00:00Z',
    '2027-03-09T12:07:31Z',
    { scheduledFor: '2027-03-09T12:05:00.000Z', skip: 'too-late' },
  ],
  [
    'a late slot with catch-up off',
    { schedule: { repeat: { frequency: 'minutely', interval: 5 }, catchUp: 'skip' } },
    '2027-03-09T12:00:00Z',
    '2027-03-09T12:06:10Z',
    { scheduledFor: '2027-03-09T12:05:00.000Z', skip: 'catch-up-off' },
  ],
  [
    'an on-time slot with catch-up off',
    { schedule: { repeat: { frequency: 'minutely', interval: 5 }, catchUp: 'skip' } },
    '2027-03-09T12:00:00Z',
    '2027-03-09T12:05:59Z',
    { scheduledFor: '2027-03-09T12:05:00.000Z', skip: null },
  ],
  [
    'an hourly slot caught up past the hours',
    {
      schedule: {
        repeat: { frequency: 'hourly', byDay: ['mon', 'tue', 'wed', 'thu', 'fri'] },
        hours: { from: '09:00', until: '17:00' },
        zone: 'UTC',
      },
    },
    '2027-03-09T16:00:00Z',
    '2027-03-09T17:25:00Z',
    { scheduledFor: '2027-03-09T17:00:00.000Z', skip: 'too-late' },
  ],
  [
    'an hourly slot caught up inside the hours',
    {
      schedule: {
        repeat: { frequency: 'hourly', byDay: ['mon', 'tue', 'wed', 'thu', 'fri'] },
        hours: { from: '09:00', until: '17:00' },
        zone: 'UTC',
      },
    },
    '2027-03-09T09:00:00Z',
    '2027-03-09T10:25:00Z',
    { scheduledFor: '2027-03-09T10:00:00.000Z', skip: null },
  ],
  [
    'an hourly slot 1 minute late across the end of the hours',
    {
      schedule: {
        repeat: { frequency: 'hourly', byDay: ['mon', 'tue', 'wed', 'thu', 'fri'] },
        hours: { from: '09:00', until: '17:00' },
        zone: 'UTC',
      },
    },
    '2027-03-09T16:00:00Z',
    '2027-03-09T17:01:00Z',
    { scheduledFor: '2027-03-09T17:00:00.000Z', skip: 'too-late' },
  ],
  [
    'a daily slot caught up overnight past the hours',
    {
      schedule: {
        repeat: { frequency: 'daily', at: ['16:50'] },
        hours: { from: '09:00', until: '17:00' },
        zone: 'UTC',
      },
    },
    '2027-03-08T16:50:00Z',
    '2027-03-10T03:00:00Z',
    { scheduledFor: '2027-03-09T16:50:00.000Z', skip: 'too-late' },
  ],
  [
    'a one-shot that is not yet due',
    { at: '2027-03-09T10:00:00Z' },
    '2027-03-09T00:00:00Z',
    '2027-03-09T09:59:59Z',
    null,
  ],
  [
    'a one-shot a year late',
    { at: '2027-03-09T10:00:00Z' },
    '2027-03-09T00:00:00Z',
    '2028-03-09T10:00:00Z',
    { scheduledFor: '2027-03-09T10:00:00.000Z', skip: null },
  ],
])('it picks for %s', (...row) => {
  const ctx = setupTest();
  const [, trigger, after, now, expected] = row;
  const due = ctx.pick(trigger, after, now);

  const summary: unknown =
    due.kind === 'fire' || due.kind === 'skip'
      ? {
          scheduledFor: new Date(due.slot.scheduledFor).toISOString(),
          skip: due.kind === 'skip' ? due.reason : null,
        }
      : null;

  expect(summary).toStrictEqual(expected);
});

test('it keeps the key and the time of a fire', () => {
  const ctx = setupTest();

  const due = ctx.pick(
    { schedule: { repeat: { frequency: 'minutely', interval: 5 } } },
    '2027-03-09T12:00:00Z',
    '2027-03-09T12:05:10Z',
  );

  expect(due).toStrictEqual({
    kind: 'fire',
    slot: {
      scheduledFor: Date.parse('2027-03-09T12:05:00Z'),
      dedupeKey: 'water-the-tomatoes|2027-03-09T12:05:00.000Z',
    },
    missed: [],
    missedCount: 0,
  });
});

test('it fires a one-shot with no missed slots', () => {
  const ctx = setupTest();

  const due = ctx.pick(
    { at: '2027-03-09T10:00:00Z' },
    '2027-03-09T00:00:00Z',
    '2027-03-09T10:00:05Z',
  );

  expect(due).toStrictEqual({
    kind: 'fire',
    slot: {
      scheduledFor: Date.parse('2027-03-09T10:00:00Z'),
      dedupeKey: 'water-the-tomatoes|2027-03-09T10:00:00.000Z',
    },
    missed: [],
    missedCount: 0,
  });
});

test('it carries the earlier slots as missed when the newest is on time', () => {
  const ctx = setupTest();

  const due = ctx.pick(
    { schedule: { repeat: { frequency: 'minutely', interval: 5 }, catchUp: 'skip' } },
    '2027-03-09T11:50:00Z',
    '2027-03-09T12:05:10Z',
  );

  expect(due).toStrictEqual({
    kind: 'fire',
    slot: expect.anything(),
    missed: [Date.parse('2027-03-09T11:55:00Z'), Date.parse('2027-03-09T12:00:00Z')],
    missedCount: 2,
  });
});

test('it counts every missed slot of a day of downtime and keeps the newest 20', () => {
  const ctx = setupTest();

  const due = ctx.pick(
    { schedule: { repeat: { frequency: 'minutely', interval: 5 } } },
    '2027-03-08T00:00:00Z',
    '2027-03-09T00:00:00Z',
  );

  const missed = due.kind === 'fire' ? due.missed : [];

  expect([due.kind, missed.length, due.kind === 'fire' ? due.missedCount : null]).toStrictEqual([
    'fire',
    20,
    288 - 1,
  ]);

  expect([missed.at(0), missed.at(-1)]).toStrictEqual([
    Date.parse('2027-03-08T22:20:00Z'),
    Date.parse('2027-03-08T23:55:00Z'),
  ]);
});

test('it walks the local slots across a daylight-saving change once each', () => {
  const due = pickDueFire({
    jobID: 'water-the-tomatoes',
    trigger: buildTrigger({
      schedule: { repeat: { frequency: 'daily', at: ['08:00'] }, zone: 'Australia/Sydney' },
    }),
    afterMs: Date.parse('2027-04-01T00:00:00Z'),
    zone: 'Australia/Sydney',
    nowMs: Date.parse('2027-04-06T00:00:00Z'),
    lastMessageAtMs: null,
  });

  expect(due).toStrictEqual({
    kind: 'fire',
    slot: expect.objectContaining({ scheduledFor: Date.parse('2027-04-05T22:00:00Z') }),
    missed: [
      Date.parse('2027-04-01T21:00:00Z'),
      Date.parse('2027-04-02T21:00:00Z'),
      Date.parse('2027-04-03T22:00:00Z'),
      Date.parse('2027-04-04T22:00:00Z'),
    ],
    missedCount: 4,
  });
});

test.each([
  [
    'a busy conversation, which waits for its quiet time',
    { from: '09:00', until: '17:00' },
    '2027-03-09T10:00:00Z',
    '2027-03-09T09:50:00Z',
    { kind: 'wait', retryAt: '2027-03-09T10:20:00.000Z' },
  ],
  [
    'a conversation quiet for the minutes',
    { from: '09:00', until: '17:00' },
    '2027-03-09T10:00:00Z',
    '2027-03-09T09:30:00Z',
    { kind: 'fire', retryAt: null },
  ],
  [
    'a conversation with no message at all',
    { from: '09:00', until: '17:00' },
    '2027-03-09T09:00:00Z',
    null,
    { kind: 'fire', retryAt: null },
  ],
  [
    'a quiet time after the hours end, which waits only until they end',
    { from: '09:00', until: '17:00' },
    '2027-03-09T16:50:00Z',
    '2027-03-09T16:45:00Z',
    { kind: 'wait', retryAt: '2027-03-09T17:00:00.001Z' },
  ],
  [
    'hours that have ended',
    { from: '09:00', until: '17:00' },
    '2027-03-09T17:00:01Z',
    '2027-03-09T17:00:00Z',
    { kind: 'window-closed', retryAt: null },
  ],
  [
    'hours that have ended, with no message at all',
    { from: '09:00', until: '17:00' },
    '2027-03-09T18:00:00Z',
    null,
    { kind: 'window-closed', retryAt: null },
  ],
  [
    'a slot far past its time but still inside the hours',
    { from: '09:00', until: '17:00' },
    '2027-03-09T16:00:00Z',
    null,
    { kind: 'fire', retryAt: null },
  ],
  [
    'hours past midnight, before they end the next morning',
    { from: '09:00', until: '02:00' },
    '2027-03-10T01:59:00Z',
    null,
    { kind: 'fire', retryAt: null },
  ],
  [
    'hours past midnight, once they end the next morning',
    { from: '09:00', until: '02:00' },
    '2027-03-10T02:00:01Z',
    null,
    { kind: 'window-closed', retryAt: null },
  ],
  [
    'hours that start and end at 09:00, which last until 09:00 the next day',
    { from: '09:00', until: '09:00' },
    '2027-03-10T08:59:00Z',
    null,
    { kind: 'fire', retryAt: null },
  ],
] as const)('#pickDueFire gives a 09:00 slot with idleMinutes 30 and %s', (...row) => {
  const ctx = setupTest();
  const [, hours, now, lastMessageAt, expected] = row;

  const due = ctx.pick(
    { schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, hours, idleMinutes: 30 } },
    '2027-03-08T10:00:00Z',
    now,
    lastMessageAt,
  );

  const retryAt = due.kind === 'wait' ? new Date(due.retryAtMs).toISOString() : null;
  const kind = due.kind === 'skip' ? due.reason : due.kind;

  expect({ kind, retryAt }).toStrictEqual(expected);
});

test('it carries the waiting slot, so its timer keys on that slot', () => {
  const ctx = setupTest();

  const due = ctx.pick(
    {
      schedule: {
        repeat: { frequency: 'daily', at: ['09:00'] },
        hours: { from: '09:00', until: '17:00' },
        idleMinutes: 30,
      },
    },
    '2027-03-08T10:00:00Z',
    '2027-03-09T09:00:00Z',
    '2027-03-09T08:55:00Z',
  );

  expect(due).toStrictEqual({
    kind: 'wait',
    retryAtMs: Date.parse('2027-03-09T09:25:00Z'),
    slot: {
      scheduledFor: Date.parse('2027-03-09T09:00:00Z'),
      dedupeKey: 'water-the-tomatoes|2027-03-09T09:00',
    },
    missed: [],
    missedCount: 0,
  });
});

test.each([
  [
    'hours on the day daylight saving ends, still open at 16:59',
    { from: '09:00', until: '17:00' },
    '09:00',
    '2027-04-04T06:59:00Z',
    { kind: 'fire', retryAt: null },
  ],
  [
    'hours on the day daylight saving ends, closed after 17:00 standard time',
    { from: '09:00', until: '17:00' },
    '09:00',
    '2027-04-04T07:00:01Z',
    { kind: 'window-closed', retryAt: null },
  ],
  [
    'hours past midnight across the change, still open before 04:00 standard time',
    { from: '22:00', until: '04:00' },
    '22:00',
    '2027-04-03T17:59:00Z',
    { kind: 'fire', retryAt: null },
  ],
  [
    'hours past midnight across the change, closed after 04:00 standard time',
    { from: '22:00', until: '04:00' },
    '22:00',
    '2027-04-03T18:00:01Z',
    { kind: 'window-closed', retryAt: null },
  ],
] as const)('#pickDueFire ends the quiet hours in Sydney local time for %s', (...row) => {
  const [, hours, at, now, expected] = row;

  const due = pickDueFire({
    jobID: 'water-the-tomatoes',
    trigger: buildTrigger({
      schedule: {
        repeat: { frequency: 'daily', at: [at] },
        hours,
        idleMinutes: 30,
        zone: 'Australia/Sydney',
      },
    }),
    afterMs: Date.parse('2027-04-02T00:00:00Z'),
    zone: 'Australia/Sydney',
    nowMs: Date.parse(now),
    lastMessageAtMs: null,
  });

  const retryAt = due.kind === 'wait' ? new Date(due.retryAtMs).toISOString() : null;
  const kind = due.kind === 'skip' ? due.reason : due.kind;

  expect({ kind, retryAt }).toStrictEqual(expected);
});

test.each([
  ['once', 'fire'],
  ['skip', 'fire'],
] as const)(
  'it runs a quiet-time job with catchUp %s for the newest slot after days of downtime, while its hours are open',
  (catchUp, expected) => {
    const ctx = setupTest();

    const due = ctx.pick(
      {
        schedule: {
          repeat: { frequency: 'daily', at: ['09:00'] },
          hours: { from: '09:00', until: '17:00' },
          idleMinutes: 30,
          catchUp,
        },
      },
      '2027-03-05T10:00:00Z',
      '2027-03-09T15:00:00Z',
    );

    const missedCount = due.kind === 'fire' ? due.missedCount : null;

    expect({ kind: due.kind, missedCount }).toStrictEqual({ kind: expected, missedCount: 3 });
  },
);

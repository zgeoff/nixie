import { expect, test } from 'bun:test';
import { buildTiming } from '../test-utils/build-timing.ts';
import { pickDueFire } from './pick-due-fire.ts';

function setupTest() {
  return {
    pick: (timing: unknown, after: string, now: string) =>
      pickDueFire({
        key: 'water-the-tomatoes',
        timing: buildTiming(timing),
        afterMs: Date.parse(after),
        zone: 'UTC',
        nowMs: Date.parse(now),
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
    { scheduledFor: '2027-03-09T17:00:00.000Z', skip: 'outside-hours' },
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
    { scheduledFor: '2027-03-09T17:00:00.000Z', skip: 'outside-hours' },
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
    { scheduledFor: '2027-03-09T16:50:00.000Z', skip: 'outside-hours' },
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
  const [, timing, after, now, expected] = row;
  const due = ctx.pick(timing, after, now);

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
    key: 'water-the-tomatoes',
    timing: buildTiming({
      schedule: { repeat: { frequency: 'daily', at: ['08:00'] }, zone: 'Australia/Sydney' },
    }),
    afterMs: Date.parse('2027-04-01T00:00:00Z'),
    zone: 'Australia/Sydney',
    nowMs: Date.parse('2027-04-06T00:00:00Z'),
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

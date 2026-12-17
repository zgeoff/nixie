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
    { schedule: { every: { minutes: 5 } } },
    '2027-03-09T12:00:00Z',
    '2027-03-09T12:04:59Z',
    null,
    null,
  ],
  [
    'a slot on time',
    { schedule: { every: { minutes: 5 } } },
    '2027-03-09T12:00:00Z',
    '2027-03-09T12:05:30Z',
    null,
    { scheduledFor: '2027-03-09T12:05:00.000Z', skip: null },
  ],
  [
    'a catch-up within half the interval',
    { schedule: { every: { minutes: 5 } } },
    '2027-03-09T12:00:00Z',
    '2027-03-09T12:07:30Z',
    null,
    { scheduledFor: '2027-03-09T12:05:00.000Z', skip: null },
  ],
  [
    'a slot beyond half the interval',
    { schedule: { every: { minutes: 5 } } },
    '2027-03-09T12:00:00Z',
    '2027-03-09T12:07:31Z',
    null,
    { scheduledFor: '2027-03-09T12:05:00.000Z', skip: 'too-late' },
  ],
  [
    'a late slot with catch-up off',
    { schedule: { every: { minutes: 5 }, catchUp: 'skip' } },
    '2027-03-09T12:00:00Z',
    '2027-03-09T12:06:10Z',
    null,
    { scheduledFor: '2027-03-09T12:05:00.000Z', skip: 'catch-up-off' },
  ],
  [
    'an on-time slot with catch-up off',
    { schedule: { every: { minutes: 5 }, catchUp: 'skip' } },
    '2027-03-09T12:00:00Z',
    '2027-03-09T12:05:59Z',
    null,
    { scheduledFor: '2027-03-09T12:05:00.000Z', skip: null },
  ],
  [
    'an idle window while the conversation is busy',
    { schedule: { every: 'day', window: { from: '09:00', until: '17:00' }, idleMinutes: 30 } },
    '2027-03-08T10:00:00Z',
    '2027-03-09T10:00:00Z',
    '2027-03-09T09:50:00Z',
    null,
  ],
  [
    'an idle window once the conversation is idle',
    { schedule: { every: 'day', window: { from: '09:00', until: '17:00' }, idleMinutes: 30 } },
    '2027-03-08T10:00:00Z',
    '2027-03-09T10:00:00Z',
    '2027-03-09T09:30:00Z',
    { scheduledFor: '2027-03-09T09:00:00.000Z', skip: null },
  ],
  [
    'an idle window with no message at all',
    { schedule: { every: 'day', window: { from: '09:00', until: '17:00' }, idleMinutes: 30 } },
    '2027-03-08T10:00:00Z',
    '2027-03-09T10:00:00Z',
    null,
    { scheduledFor: '2027-03-09T09:00:00.000Z', skip: null },
  ],
  [
    'an idle window past its end',
    { schedule: { every: 'day', window: { from: '09:00', until: '17:00' }, idleMinutes: 30 } },
    '2027-03-08T10:00:00Z',
    '2027-03-09T17:00:01Z',
    '2027-03-09T17:00:00Z',
    { scheduledFor: '2027-03-09T09:00:00.000Z', skip: 'window-closed' },
  ],
  [
    'an idle window past its end with catch-up off',
    {
      schedule: {
        every: 'day',
        window: { from: '09:00', until: '17:00' },
        idleMinutes: 30,
        catchUp: 'skip',
      },
    },
    '2027-03-08T10:00:00Z',
    '2027-03-09T18:00:00Z',
    null,
    { scheduledFor: '2027-03-09T09:00:00.000Z', skip: 'window-closed' },
  ],
  [
    'a window without idleMinutes inside the window',
    { schedule: { every: 'day', window: { from: '09:00', until: '17:00' } } },
    '2027-03-08T10:00:00Z',
    '2027-03-09T16:59:00Z',
    null,
    { scheduledFor: '2027-03-09T09:00:00.000Z', skip: null },
  ],
  [
    'a window without idleMinutes past its end, within half the interval',
    { schedule: { every: 'day', window: { from: '09:00', until: '17:00' } } },
    '2027-03-08T10:00:00Z',
    '2027-03-09T20:59:00Z',
    null,
    { scheduledFor: '2027-03-09T09:00:00.000Z', skip: null },
  ],
  [
    'a window without idleMinutes past its end, beyond half the interval',
    { schedule: { every: 'day', window: { from: '09:00', until: '17:00' } } },
    '2027-03-08T10:00:00Z',
    '2027-03-09T21:01:00Z',
    null,
    { scheduledFor: '2027-03-09T09:00:00.000Z', skip: 'too-late' },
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
    null,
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
    null,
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
    null,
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
    null,
    { scheduledFor: '2027-03-09T16:50:00.000Z', skip: 'too-late' },
  ],
  [
    'a one-shot that is not yet due',
    { at: '2027-03-09T10:00:00Z' },
    '2027-03-09T00:00:00Z',
    '2027-03-09T09:59:59Z',
    null,
    null,
  ],
  [
    'a one-shot a year late',
    { at: '2027-03-09T10:00:00Z' },
    '2027-03-09T00:00:00Z',
    '2028-03-09T10:00:00Z',
    null,
    { scheduledFor: '2027-03-09T10:00:00.000Z', skip: null },
  ],
])('it picks for %s', (...row) => {
  const ctx = setupTest();
  const [, trigger, after, now, lastMessageAt, expected] = row;
  const due = ctx.pick(trigger, after, now, lastMessageAt);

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
    { schedule: { every: { minutes: 5 } } },
    '2027-03-09T12:00:00Z',
    '2027-03-09T12:05:10Z',
  );

  expect(due).toStrictEqual({
    kind: 'fire',
    slot: {
      scheduledFor: Date.parse('2027-03-09T12:05:00Z'),
      until: null,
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
      until: null,
      dedupeKey: 'water-the-tomatoes|2027-03-09T10:00:00.000Z',
    },
    missed: [],
    missedCount: 0,
  });
});

test('it carries the earlier slots as missed when the newest is on time', () => {
  const ctx = setupTest();

  const due = ctx.pick(
    { schedule: { every: { minutes: 5 }, catchUp: 'skip' } },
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
    { schedule: { every: { minutes: 5 } } },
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
    trigger: buildTrigger({ schedule: { every: 'day', at: '08:00', zone: 'Australia/Sydney' } }),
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

test('it waits in an idle window until the conversation has been quiet for its minutes', () => {
  const ctx = setupTest();

  const due = ctx.pick(
    { schedule: { every: 'day', window: { from: '09:00', until: '17:00' }, idleMinutes: 30 } },
    '2027-03-08T10:00:00Z',
    '2027-03-09T10:00:00Z',
    '2027-03-09T09:50:00Z',
  );

  expect(due).toStrictEqual({ kind: 'wait', retryAtMs: Date.parse('2027-03-09T10:20:00Z') });
});

test('it waits no later than just past the end of an idle window', () => {
  const ctx = setupTest();

  const due = ctx.pick(
    { schedule: { every: 'day', window: { from: '09:00', until: '17:00' }, idleMinutes: 30 } },
    '2027-03-08T10:00:00Z',
    '2027-03-09T16:50:00Z',
    '2027-03-09T16:45:00Z',
  );

  expect(due).toStrictEqual({ kind: 'wait', retryAtMs: Date.parse('2027-03-09T17:00:00Z') + 1 });
});

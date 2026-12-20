import { expect, test } from 'bun:test';
import type { JobSchedule } from '../types.ts';
import { pickJobDueFire } from './pick-job-due-fire.ts';

function setupTest() {
  return {
    pick: (schedule: JobSchedule, after: string, now: string, lastMessageAt: string | null) =>
      pickJobDueFire({
        jobID: 'water-the-tomatoes',
        timing: { schedule },
        afterMs: Date.parse(after),
        zone: 'UTC',
        nowMs: Date.parse(now),
        lastMessageAtMs: lastMessageAt === null ? null : Date.parse(lastMessageAt),
      }),
  };
}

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
] as const)('#pickJobDueFire gives a 09:00 slot with idleMinutes 30 and %s', (...row) => {
  const ctx = setupTest();
  const [, hours, now, lastMessageAt, expected] = row;

  const due = ctx.pick(
    {
      repeat: { frequency: 'daily', at: ['09:00'] },
      hours,
      idleMinutes: 30,
      zone: 'UTC',
      catchUp: 'once',
    },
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
      repeat: { frequency: 'daily', at: ['09:00'] },
      hours: { from: '09:00', until: '17:00' },
      idleMinutes: 30,
      zone: 'UTC',
      catchUp: 'once',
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
] as const)('#pickJobDueFire ends the quiet hours in Sydney local time for %s', (...row) => {
  const [, hours, at, now, expected] = row;

  const due = pickJobDueFire({
    jobID: 'water-the-tomatoes',
    timing: {
      schedule: {
        repeat: { frequency: 'daily', at: [at] },
        hours,
        idleMinutes: 30,
        zone: 'Australia/Sydney',
        catchUp: 'once',
      },
    },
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
        repeat: { frequency: 'daily', at: ['09:00'] },
        hours: { from: '09:00', until: '17:00' },
        idleMinutes: 30,
        zone: 'UTC',
        catchUp,
      },
      '2027-03-05T10:00:00Z',
      '2027-03-09T15:00:00Z',
      null,
    );

    const missedCount = due.kind === 'fire' ? due.missedCount : null;

    expect({ kind: due.kind, missedCount }).toStrictEqual({ kind: expected, missedCount: 3 });
  },
);

test('it decides a schedule with hours and no idleMinutes by the timers catch-up rules', () => {
  const ctx = setupTest();

  const due = ctx.pick(
    {
      repeat: { frequency: 'hourly', byDay: ['mon', 'tue', 'wed', 'thu', 'fri'] },
      hours: { from: '09:00', until: '17:00' },
      zone: 'UTC',
      catchUp: 'once',
    },
    '2027-03-09T16:00:00Z',
    '2027-03-09T17:25:00Z',
    null,
  );

  expect(due).toStrictEqual({
    kind: 'skip',
    reason: 'too-late',
    slot: expect.objectContaining({ scheduledFor: Date.parse('2027-03-09T17:00:00Z') }),
    missed: [],
    missedCount: 0,
  });
});

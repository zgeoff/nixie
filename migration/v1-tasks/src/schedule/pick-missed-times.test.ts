import { expect, test } from 'bun:test';
import { pickMissedTimes } from './pick-missed-times';
import type { MissedTimes, MissedTimesFacts } from './pick-missed-times';

interface MissedCase {
  readonly name: string;
  readonly wait: MissedTimesFacts['wait'];
  readonly expected: MissedTimes;
}

test.each<MissedCase>([
  {
    name: 'one run for a one-time task whose time went by',
    wait: { on: 'time.at', match: { at: Date.parse('2027-03-02T09:00:00Z') } },
    expected: { kind: 'catch-up', dueCount: 1 },
  },
  {
    name: 'none for a one-time task whose time is still to come',
    wait: { on: 'time.at', match: { at: Date.parse('2027-03-09T09:00:00Z') } },
    expected: { kind: 'none' },
  },
  {
    name: "one run for each of a daily task's three mornings, in the user's zone",
    wait: {
      on: 'time.repeats',
      match: {
        schedule: {
          repeat: { frequency: 'daily', at: ['07:00'] },
          zone: 'owner',
          catchUp: 'once',
        },
      },
    },
    expected: { kind: 'catch-up', dueCount: 3 },
  },
  {
    name: 'none for a weekly task whose day has not come',
    wait: {
      on: 'time.repeats',
      match: {
        schedule: {
          repeat: { frequency: 'weekly', byDay: ['sat'], at: ['07:00'] },
          zone: 'UTC',
          catchUp: 'once',
        },
      },
    },
    expected: { kind: 'none' },
  },
  {
    name: 'no run for a daily task that catches nothing up',
    wait: {
      on: 'time.repeats',
      match: {
        schedule: {
          repeat: { frequency: 'daily', at: ['07:00'] },
          zone: 'owner',
          catchUp: 'skip',
        },
      },
    },
    expected: { kind: 'skip', dueCount: 3, reason: 'catch-up-off' },
  },
  {
    name: 'no run for an hourly task whose hours are over',
    wait: {
      on: 'time.repeats',
      match: {
        schedule: {
          repeat: { frequency: 'hourly' },
          hours: { from: '06:00', until: '08:00' },
          zone: 'UTC',
          catchUp: 'once',
        },
      },
    },
    expected: { kind: 'skip', dueCount: 9, reason: 'outside-hours' },
  },
])('it gives $name', (row) => {
  const missed = pickMissedTimes({
    wait: row.wait,
    afterMs: Date.parse('2027-02-28T12:00:00Z'),
    nowMs: Date.parse('2027-03-03T12:00:00Z'),
    userZone: 'Europe/Lisbon',
  });

  expect(missed).toStrictEqual(row.expected);
});

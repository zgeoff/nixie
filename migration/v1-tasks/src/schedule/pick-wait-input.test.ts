import { expect, test } from 'bun:test';
import { pickWaitInput } from './pick-wait-input';

test.each([
  [
    'a day at a time as daily',
    { schedule: { every: 'day', at: '07:30', zone: 'owner', catchUp: 'once' } },
    {
      on: 'time.repeats',
      match: {
        schedule: {
          repeat: { frequency: 'daily', at: ['07:30'] },
          zone: 'owner',
          catchUp: 'once',
        },
      },
    },
  ],
  [
    'a week on a day as weekly, in a zone of its own',
    { schedule: { every: 'week', on: 'mon', at: '09:00', zone: 'UTC', catchUp: 'skip' } },
    {
      on: 'time.repeats',
      match: {
        schedule: {
          repeat: { frequency: 'weekly', byDay: ['mon'], at: ['09:00'] },
          zone: 'UTC',
          catchUp: 'skip',
        },
      },
    },
  ],
  [
    'an hour as hourly',
    { schedule: { every: 'hour', zone: 'UTC', catchUp: 'once' } },
    {
      on: 'time.repeats',
      match: { schedule: { repeat: { frequency: 'hourly' }, zone: 'UTC', catchUp: 'once' } },
    },
  ],
  [
    'minutes whose steps fit the offset as minutely',
    { schedule: { every: { minutes: 30 }, zone: 'Australia/Sydney', catchUp: 'once' } },
    {
      on: 'time.repeats',
      match: {
        schedule: {
          repeat: { frequency: 'minutely', interval: 30, starts: '1970-01-01' },
          zone: 'Australia/Sydney',
          catchUp: 'once',
        },
      },
    },
  ],
  [
    'a schedule in the repeat shape as it is, with its hours',
    {
      schedule: {
        repeat: { frequency: 'daily', at: ['07:30'] },
        hours: { from: '07:00', until: '09:00' },
        zone: 'owner',
        catchUp: 'once',
      },
    },
    {
      on: 'time.repeats',
      match: {
        schedule: {
          repeat: { frequency: 'daily', at: ['07:30'] },
          hours: { from: '07:00', until: '09:00' },
          zone: 'owner',
          catchUp: 'once',
        },
      },
    },
  ],
  [
    'a day with a quiet window as a wait for a quiet conversation',
    {
      schedule: {
        every: 'day',
        window: { from: '09:00', until: '17:00' },
        idleMinutes: 30,
        zone: 'owner',
        catchUp: 'once',
      },
    },
    { on: 'conversation.quiet', match: { from: '09:00', to: '17:00', quietMinutes: 30 } },
  ],
  [
    "a week with a quiet window in the user's zone as a quiet wait on that day",
    {
      schedule: {
        every: 'week',
        on: 'sat',
        at: '07:00',
        window: { from: '10:00', until: '12:00' },
        idleMinutes: 15,
        zone: 'Australia/Sydney',
        catchUp: 'skip',
      },
    },
    {
      on: 'conversation.quiet',
      match: { from: '10:00', to: '12:00', quietMinutes: 15, byDay: ['sat'] },
    },
  ],
  [
    'a one-time trigger as its time',
    { at: '2027-03-09T14:00:00+11:00' },
    { on: 'time.at', match: { at: Date.parse('2027-03-09T14:00:00+11:00') } },
  ],
])('it converts %s', (_case, trigger, input) => {
  const picked: unknown = pickWaitInput(trigger, {
    userZone: 'Australia/Sydney',
    epochOffsetMinutes: 600,
  });

  expect(picked).toStrictEqual({ kind: 'input', input });
});

test.each([
  [
    'a window',
    {
      schedule: {
        every: 'day',
        window: { from: '09:00', until: '11:00' },
        zone: 'owner',
        catchUp: 'once',
      },
    },
    'once in a window',
  ],
  [
    'an hourly quiet window',
    {
      schedule: {
        every: 'hour',
        window: { from: '09:00', until: '11:00' },
        idleMinutes: 30,
        zone: 'owner',
        catchUp: 'once',
      },
    },
    'repeats in a way',
  ],
  [
    "a quiet window in a zone other than the user's",
    {
      schedule: {
        every: 'day',
        window: { from: '09:00', until: '11:00' },
        idleMinutes: 30,
        zone: 'Europe/Lisbon',
        catchUp: 'once',
      },
    },
    'the zone Europe/Lisbon, and v2 reads those hours in yours, which is Australia/Sydney',
  ],
  [
    'quiet minutes with no window',
    { schedule: { every: 'day', at: '07:30', idleMinutes: 30, zone: 'UTC', catchUp: 'once' } },
    'outside any window',
  ],
  [
    'minutes whose steps miss the offset',
    { schedule: { every: { minutes: 45 }, zone: 'UTC', catchUp: 'once' } },
    'every 45 minutes',
  ],
])('it leaves %s unrepresentable', (_case, trigger, reason) => {
  const picked = pickWaitInput(trigger, { userZone: 'Australia/Sydney', epochOffsetMinutes: 600 });

  expect(picked).toStrictEqual({
    kind: 'unrepresentable',
    reason: expect.stringContaining(reason),
  });
});

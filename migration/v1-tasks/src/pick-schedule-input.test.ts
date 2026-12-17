import { expect, test } from 'bun:test';
import { pickScheduleInput } from './pick-schedule-input';

test.each([
  [
    'a day at a time as daily',
    { schedule: { every: 'day', at: '07:30', zone: 'owner', catchUp: 'once' } },
    { schedule: { repeat: { frequency: 'daily', at: ['07:30'] }, zone: 'owner', catchUp: 'once' } },
  ],
  [
    'a week on a day as weekly',
    { schedule: { every: 'week', on: 'mon', at: '09:00', zone: 'UTC', catchUp: 'skip' } },
    {
      schedule: {
        repeat: { frequency: 'weekly', byDay: ['mon'], at: ['09:00'] },
        zone: 'UTC',
        catchUp: 'skip',
      },
    },
  ],
  [
    'an hour as hourly',
    { schedule: { every: 'hour', zone: 'UTC', catchUp: 'once' } },
    { schedule: { repeat: { frequency: 'hourly' }, zone: 'UTC', catchUp: 'once' } },
  ],
  [
    'minutes whose steps fit the offset as minutely',
    { schedule: { every: { minutes: 30 }, zone: 'Australia/Sydney', catchUp: 'once' } },
    {
      schedule: {
        repeat: { frequency: 'minutely', interval: 30 },
        zone: 'Australia/Sydney',
        catchUp: 'once',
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
      schedule: {
        repeat: { frequency: 'daily', at: ['07:30'] },
        hours: { from: '07:00', until: '09:00' },
        zone: 'owner',
        catchUp: 'once',
      },
    },
  ],
  [
    'a day with a quiet window as daily from the window start, with hours and idleMinutes',
    {
      schedule: {
        every: 'day',
        window: { from: '09:00', until: '17:00' },
        idleMinutes: 30,
        zone: 'owner',
        catchUp: 'once',
      },
    },
    {
      schedule: {
        repeat: { frequency: 'daily', at: ['09:00'] },
        hours: { from: '09:00', until: '17:00' },
        idleMinutes: 30,
        zone: 'owner',
        catchUp: 'once',
      },
    },
  ],
  [
    'a week with a quiet window as weekly from the window start, with hours and idleMinutes',
    {
      schedule: {
        every: 'week',
        on: 'sat',
        at: '07:00',
        window: { from: '10:00', until: '12:00' },
        idleMinutes: 15,
        zone: 'UTC',
        catchUp: 'skip',
      },
    },
    {
      schedule: {
        repeat: { frequency: 'weekly', byDay: ['sat'], at: ['10:00'] },
        hours: { from: '10:00', until: '12:00' },
        idleMinutes: 15,
        zone: 'UTC',
        catchUp: 'skip',
      },
    },
  ],
  [
    'a one-time trigger as it is',
    { at: '2027-03-09T14:00:00+11:00' },
    { at: '2027-03-09T14:00:00+11:00' },
  ],
])('it converts %s', (_case, trigger, input) => {
  expect(pickScheduleInput(trigger, 600)).toStrictEqual({ kind: 'input', input });
});

test.each([
  [
    'a window',
    {
      schedule: {
        every: 'day',
        window: { from: '09:00', until: '11:00' },
        zone: 'UTC',
        catchUp: 'once',
      },
    },
  ],
  [
    'an hourly quiet window',
    {
      schedule: {
        every: 'hour',
        window: { from: '09:00', until: '11:00' },
        idleMinutes: 30,
        zone: 'UTC',
        catchUp: 'once',
      },
    },
  ],
  [
    'quiet minutes with no window',
    { schedule: { every: 'day', at: '07:30', idleMinutes: 30, zone: 'UTC', catchUp: 'once' } },
  ],
  [
    'minutes whose steps miss the offset',
    { schedule: { every: { minutes: 45 }, zone: 'UTC', catchUp: 'once' } },
  ],
])('it leaves %s unrepresentable', (_case, trigger) => {
  expect(pickScheduleInput(trigger, 600)).toStrictEqual({
    kind: 'unrepresentable',
    reason: expect.any(String),
  });
});

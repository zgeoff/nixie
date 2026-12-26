import { expect, test } from 'bun:test';
import type { Schedule } from '@heynixie/timers';
import { pickTimerKey } from './pick-timer-key.ts';

function setupTest() {
  const daily: Schedule = {
    repeat: { frequency: 'daily', at: ['08:00', '17:00'] },
    zone: 'owner',
    catchUp: 'once',
  };

  return {
    daily,
    pick: (schedule: Schedule) => pickTimerKey('wait-1', schedule, (text) => text),
  };
}

test.each<[string, Schedule]>([
  [
    'a start date filled in',
    {
      repeat: { frequency: 'daily', at: ['08:00', '17:00'], starts: '2027-03-01' },
      zone: 'owner',
      catchUp: 'once',
    },
  ],
  [
    'its times in another order',
    { repeat: { frequency: 'daily', at: ['17:00', '08:00'] }, zone: 'owner', catchUp: 'once' },
  ],
  [
    'an interval of 1 written out',
    {
      repeat: { frequency: 'daily', interval: 1, at: ['08:00', '17:00'] },
      zone: 'owner',
      catchUp: 'once',
    },
  ],
  [
    'a time named twice',
    {
      repeat: { frequency: 'daily', at: ['08:00', '17:00', '08:00'] },
      zone: 'owner',
      catchUp: 'once',
    },
  ],
])('it gives the same key for %s', (_case, schedule) => {
  const ctx = setupTest();

  expect(ctx.pick(schedule)).toBe(ctx.pick(ctx.daily));
});

test.each<[string, Schedule]>([
  [
    'another time',
    { repeat: { frequency: 'daily', at: ['08:00'] }, zone: 'owner', catchUp: 'once' },
  ],
  [
    'another interval',
    {
      repeat: { frequency: 'daily', interval: 2, at: ['08:00', '17:00'] },
      zone: 'owner',
      catchUp: 'once',
    },
  ],
  [
    'another zone',
    {
      repeat: { frequency: 'daily', at: ['08:00', '17:00'] },
      zone: 'Europe/Lisbon',
      catchUp: 'once',
    },
  ],
  [
    'another catch-up',
    { repeat: { frequency: 'daily', at: ['08:00', '17:00'] }, zone: 'owner', catchUp: 'skip' },
  ],
])('it gives another key for %s', (_case, schedule) => {
  const ctx = setupTest();

  expect(ctx.pick(schedule)).not.toBe(ctx.pick(ctx.daily));
});

import { expect, test } from 'bun:test';
import { buildRepeat } from './build-repeat.ts';
import { toRepeatDraft } from './to-repeat-draft.ts';
import type { RepeatSchedule } from './types.ts';

test.each([
  {
    name: 'drops the times when a daily repeat becomes hourly and keeps its limits',
    repeat: { frequency: 'daily', byMonth: [3], at: ['09:00'] },
    change: { frequency: 'hourly' },
    built: { frequency: 'hourly', byMonth: [3] },
  },
  {
    name: 'drops the days when a weekly repeat becomes daily',
    repeat: { frequency: 'weekly', byDay: ['tue'], at: ['09:00'] },
    change: { frequency: 'daily' },
    built: { frequency: 'daily', at: ['09:00'] },
  },
  {
    name: 'keeps the day of a monthly repeat that changes its time',
    repeat: { frequency: 'monthly', byDay: [{ day: 'fri', nth: -1 }], at: ['09:00'] },
    change: { times: '10:30' },
    built: { frequency: 'monthly', byDay: [{ day: 'fri', nth: -1 }], at: ['10:30'] },
  },
  {
    name: 'keeps a weekly repeat that takes its day from its start date',
    repeat: { frequency: 'weekly', starts: '2032-04-20', at: ['09:00'] },
    change: {},
    built: { frequency: 'weekly', starts: '2032-04-20', at: ['09:00'] },
  },
] satisfies readonly {
  name: string;
  repeat: RepeatSchedule['repeat'];
  change: object;
  built: RepeatSchedule['repeat'];
}[])('it $name', (row) => {
  const saved: RepeatSchedule = { repeat: row.repeat, zone: 'owner', catchUp: 'skip' };

  expect(buildRepeat(saved, { ...toRepeatDraft(saved), ...row.change })).toStrictEqual({
    schedule: { repeat: row.built, zone: 'owner', catchUp: 'skip' },
  });
});

test.each([
  ['interval', { interval: '0' }, 'Enter a whole number from 1 to 1000.'],
  ['days', { frequency: 'weekly' }, 'Choose at least one day.'],
  ['times', { times: '24:05' }, 'Enter each time as HH:MM, separated by commas.'],
  ['starts', { interval: '2' }, 'Choose a start date.'],
] as const)('it refuses a repeat with a wrong %s', (field, change, message) => {
  const saved: RepeatSchedule = {
    repeat: { frequency: 'daily', at: ['09:00'] },
    zone: 'owner',
    catchUp: 'once',
  };

  expect(buildRepeat(saved, { ...toRepeatDraft(saved), ...change })).toStrictEqual({
    field,
    message,
  });
});

import { expect, test } from 'bun:test';
import { parseScheduleTaskInput } from './parse-schedule-task-input.ts';

test('it accepts a name, a brief and a one-time at', () => {
  expect(
    parseScheduleTaskInput({
      name: 'Bins',
      brief: 'Say which bin.',
      at: '2026-03-02T09:00:00+11:00',
    }),
  ).toStrictEqual({
    kind: 'valid',
    input: { name: 'Bins', brief: 'Say which bin.', at: '2026-03-02T09:00:00+11:00' },
  });
});

test('it fills the zone and catch-up of a repeat left without them', () => {
  expect(
    parseScheduleTaskInput({
      name: 'Fern',
      brief: 'Check the fern.',
      schedule: { repeat: { frequency: 'daily', at: ['09:00'] } },
    }),
  ).toStrictEqual({
    kind: 'valid',
    input: {
      name: 'Fern',
      brief: 'Check the fern.',
      schedule: { repeat: { frequency: 'daily', at: ['09:00'] }, zone: 'owner', catchUp: 'once' },
    },
  });
});

test.each([
  [
    'both at and schedule',
    { at: '2026-03-02T09:00:00+11:00', schedule: { repeat: { frequency: 'daily' } } },
  ],
  ['neither at nor schedule', {}],
])('it refuses %s', (_, when) => {
  expect(parseScheduleTaskInput({ name: 'Bins', brief: 'Say which bin.', ...when })).toStrictEqual({
    kind: 'invalid',
    issue: 'set exactly one of at, for one time, or schedule, to repeat',
  });
});

test('it refuses the v1 schedule shape, which only an import brings in', () => {
  expect(
    parseScheduleTaskInput({
      name: 'Fern',
      brief: 'Check the fern.',
      schedule: { every: 'day', at: '09:00' },
    }),
  ).toStrictEqual({ kind: 'invalid', issue: expect.stringContaining('schedule.repeat') });
});

test('it refuses a start the task start refuses, such as one with no brief', () => {
  expect(parseScheduleTaskInput({ name: 'Bins', at: '2026-03-02T09:00:00+11:00' })).toStrictEqual({
    kind: 'invalid',
    issue: expect.any(String),
  });
});

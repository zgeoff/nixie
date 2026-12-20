import { expect, test } from 'bun:test';
import { parseJobTiming } from './parse-job-timing.ts';

test('it keeps the quiet minutes of a schedule, with the defaults filled', () => {
  const schedule = {
    repeat: { frequency: 'daily', at: ['09:00'] },
    hours: { from: '09:00', until: '17:00' },
    idleMinutes: 720,
  };

  expect(parseJobTiming({ schedule })).toStrictEqual({
    kind: 'valid',
    input: {
      schedule: {
        repeat: { frequency: 'daily', at: ['09:00'] },
        hours: { from: '09:00', until: '17:00' },
        idleMinutes: 720,
        zone: 'owner',
        catchUp: 'once',
      },
    },
  });
});

test('it reads a schedule with no quiet minutes as the timing parser does', () => {
  expect(
    parseJobTiming({ schedule: { repeat: { frequency: 'daily', at: ['08:30'] } } }),
  ).toStrictEqual({
    kind: 'valid',
    input: {
      schedule: { repeat: { frequency: 'daily', at: ['08:30'] }, zone: 'owner', catchUp: 'once' },
    },
  });
});

test('it reads a one-time job as the timing parser does', () => {
  expect(parseJobTiming({ at: '2027-03-09T14:00:00+11:00' })).toStrictEqual({
    kind: 'valid',
    input: { at: '2027-03-09T14:00:00+11:00' },
  });
});

test.each([0, 721, 1.5, '30'])('it refuses idleMinutes of %j', (idleMinutes) => {
  const schedule = {
    repeat: { frequency: 'daily', at: ['09:00'] },
    hours: { from: '09:00', until: '17:00' },
    idleMinutes,
  };

  expect(parseJobTiming({ schedule })).toStrictEqual({
    kind: 'invalid',
    issue: 'set idleMinutes to a whole number from 1 to 720',
  });
});

test('it names idleMinutes among the keys a schedule takes when it refuses an unknown key', () => {
  const schedule = { repeat: { frequency: 'daily', at: ['09:00'] }, every: 'day' };

  expect(parseJobTiming({ schedule })).toStrictEqual({
    kind: 'invalid',
    issue: 'schedule takes repeat, hours, idleMinutes, zone and catchUp, not every',
  });
});

test('it refuses a schedule with quiet minutes whose repeat the timing parser refuses', () => {
  const schedule = { repeat: { frequency: 'fortnightly' }, idleMinutes: 30 };

  expect(parseJobTiming({ schedule })).toStrictEqual({
    kind: 'invalid',
    issue: expect.stringContaining('repeat.frequency'),
  });
});

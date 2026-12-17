import { expect, test } from 'bun:test';
import { buildSchedule } from './build-schedule.ts';

test('it fills the defaults of a schedule', () => {
  expect(buildSchedule({ repeat: { frequency: 'hourly' } })).toStrictEqual({
    repeat: { frequency: 'hourly' },
    zone: 'owner',
    catchUp: 'once',
  });
});

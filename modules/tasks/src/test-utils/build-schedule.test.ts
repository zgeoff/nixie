import { expect, test } from 'bun:test';
import { buildSchedule } from './build-schedule.ts';

test('it fills the defaults of a schedule', () => {
  expect(buildSchedule({ every: 'hour' })).toStrictEqual({
    every: 'hour',
    zone: 'owner',
    catchUp: 'once',
  });
});

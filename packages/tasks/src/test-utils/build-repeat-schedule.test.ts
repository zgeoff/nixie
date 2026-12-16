import { expect, test } from 'bun:test';
import { buildRepeatSchedule } from './build-repeat-schedule.ts';

test('it fills the defaults of a repeat schedule', () => {
  expect(buildRepeatSchedule({ repeat: { frequency: 'hourly' } })).toStrictEqual({
    repeat: { frequency: 'hourly' },
    zone: 'owner',
    catchUp: 'once',
  });
});

test('it throws on a legacy schedule', () => {
  expect(() => buildRepeatSchedule({ every: 'hour' })).toThrowWithMessage(Error, /repeat shape/u);
});

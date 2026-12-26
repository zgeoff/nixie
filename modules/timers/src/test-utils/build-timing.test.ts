import { expect, test } from 'bun:test';
import { buildTiming } from './build-timing.ts';

test('it fills the defaults of a schedule', () => {
  expect(
    buildTiming({ schedule: { repeat: { frequency: 'daily', at: ['08:30'] } } }),
  ).toStrictEqual({
    schedule: { repeat: { frequency: 'daily', at: ['08:30'] }, zone: 'owner', catchUp: 'once' },
  });
});

test('it throws on a value that is no timing', () => {
  expect(() => buildTiming({ schedule: { every: 'month' } })).toThrowWithMessage(
    Error,
    /not a timing/u,
  );
});

import { expect, test } from 'bun:test';
import { buildTrigger } from './build-trigger.ts';

test('it fills the defaults of a schedule', () => {
  expect(buildTrigger({ schedule: { every: 'day', at: '08:30' } })).toStrictEqual({
    schedule: { every: 'day', at: '08:30', zone: 'owner', catchUp: 'once' },
  });
});

test('it throws on a value that is no trigger', () => {
  expect(() => buildTrigger({ schedule: { every: 'month' } })).toThrowWithMessage(
    Error,
    /not a trigger/u,
  );
});

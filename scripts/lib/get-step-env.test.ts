import { expect, test } from 'bun:test';
import { getStepEnv } from './get-step-env.ts';

test('it returns the value the step sets', () => {
  expect(getStepEnv({ TAG: 'v1.4.0' }, 'TAG')).toBe('v1.4.0');
});

test.each([
  ['leaves it out', {}],
  ['sets it to nothing', { TAG: '' }],
])('it throws, naming the variable, when the step %s', (_name, env) => {
  expect(() => getStepEnv(env, 'TAG')).toThrowWithMessage(Error, 'the step sets no TAG in its env');
});

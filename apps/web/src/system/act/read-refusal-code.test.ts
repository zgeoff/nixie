import { expect, test } from 'bun:test';
import { ActionFailureError } from './action-failure-error.ts';
import { readRefusalCode } from './read-refusal-code.ts';

test('it reads the code of a refused change', () => {
  const error = new ActionFailureError('memory.undo', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { code: 'STALE_VERSION', message: 'The fern item changed.' },
  });

  expect(readRefusalCode(error)).toBe('STALE_VERSION');
});

test.each([
  [
    'a refusal with no code',
    new ActionFailureError('memory.undo', { kind: 'refused', actionID: 'action-1', refusal: 'no' }),
  ],
  ['an error that is not an action failure', new Error('the network dropped')],
])('it reads no code from %s', (_case, error) => {
  expect(readRefusalCode(error)).toBeNull();
});

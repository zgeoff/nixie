import { expect, test } from 'bun:test';
import { ActionFailureError } from './action-failure-error.ts';
import { readRefusalKind } from './read-refusal-kind.ts';

test('it reads the kind of a refused change', () => {
  const error = new ActionFailureError('memory.undo', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'stale', message: 'The fern item changed.' },
  });

  expect(readRefusalKind(error)).toBe('stale');
});

test.each([
  [
    'a refusal with no kind',
    new ActionFailureError('memory.undo', { kind: 'refused', actionID: 'action-1', refusal: 'no' }),
  ],
  ['an error that is not an action failure', new Error('the network dropped')],
])('it reads no kind from %s', (_case, error) => {
  expect(readRefusalKind(error)).toBeNull();
});

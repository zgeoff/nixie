import { expect, test } from 'bun:test';
import { ActionFailureError } from './action-failure-error.ts';
import { readRefusalKind } from './read-refusal-kind.ts';

test('it reads the kind of a refused change', () => {
  const error = new ActionFailureError('threads.stop-wait', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'unknown-wait', sentence: 'No such trigger.' },
  });

  expect(readRefusalKind(error)).toBe('unknown-wait');
});

test.each([
  [
    'a refusal with no kind',
    new ActionFailureError('threads.stop-wait', {
      kind: 'refused',
      actionID: 'action-1',
      refusal: 'no',
    }),
  ],
  ['an error that is not an action failure', new Error('the network dropped')],
])('it reads no kind from %s', (_case, error) => {
  expect(readRefusalKind(error)).toBeNull();
});

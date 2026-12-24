import { expect, test } from 'bun:test';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { pickRefusalKind } from './pick-refusal-kind.ts';

test('it gives the kind of a refusal', () => {
  const error = new ActionFailureError('moments.read', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'not-found' },
  });

  expect(pickRefusalKind(error)).toBe('not-found');
});

test('it gives nothing for a call that failed another way', () => {
  expect(pickRefusalKind(new Error('the connection dropped'))).toBeNull();
});

import { expect, test } from 'bun:test';
import { ActionFailureError } from '../act/action-failure-error.ts';
import { isFileGone } from './is-file-gone.ts';

test.each([
  { kind: 'no-file', expected: true },
  { kind: 'too-long', expected: false },
])('it answers $expected for a post refused with $kind', (row) => {
  const error = new ActionFailureError('conversation.post', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: row.kind },
  });

  expect(isFileGone(error)).toBe(row.expected);
});

test('it answers false when nixie never answered', () => {
  expect(isFileGone(new TypeError('Failed to fetch'))).toBe(false);
});

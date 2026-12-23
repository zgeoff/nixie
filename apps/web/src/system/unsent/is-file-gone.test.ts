import { expect, test } from 'bun:test';
import { ActionFailureError } from '../act/action-failure-error.ts';
import { isFileGone } from './is-file-gone.ts';

test.each([
  { name: 'a missing file', kind: 'no-file', expected: true },
  { name: 'too many files', kind: 'too-many-files', expected: false },
])('it reads a refusal for $name as a file that is gone: $expected', (row) => {
  const error = new ActionFailureError('conversation.post', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: row.kind },
  });

  expect(isFileGone(error)).toBe(row.expected);
});

test('it reads a lost answer as no word of the file', () => {
  expect(isFileGone(new TypeError('Failed to fetch'))).toBe(false);
});

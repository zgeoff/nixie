import { expect, test } from 'bun:test';
import { describeError } from './describe-error.ts';

test.each([
  ['an error with a message', new Error('the shed is locked'), 'the shed is locked'],
  ['a thrown string', 'the shed is locked', 'the shed is locked'],
  ['a thrown empty string', '', 'an error with no message'],
  ['a thrown number', 42, '42'],
  ['a value with no prototype', Object.create(null), 'a thrown value that could not be described'],
])('it describes %s', (_name, error, description) => {
  expect(describeError(error)).toBe(description);
});

test('it names the error type when the message is empty', () => {
  const error = new TypeError('placeholder');

  error.message = '';

  expect(describeError(error)).toBe('TypeError with no message');
});

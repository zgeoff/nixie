import { expect, test } from 'bun:test';
import { checkRootKey } from './check-root-key.ts';

test('it takes a key with the newline that a command prints after it', () => {
  const key = Buffer.alloc(32, 7).toString('base64');

  expect(checkRootKey(`${key}\n`)).toBe(key);
});

test.each([
  ['a key of 16 bytes', Buffer.alloc(16, 7).toString('base64')],
  ['a key that is plain text', 'thirty-two-characters-of-a-text!'],
  ['an empty key', ''],
])('it refuses %s, and never prints it', (_name, rootKey) => {
  expect(() => checkRootKey(rootKey)).toThrowWithMessage(
    Error,
    'rootKey must be 32 bytes in base64, such as openssl rand -base64 32 prints',
  );
});

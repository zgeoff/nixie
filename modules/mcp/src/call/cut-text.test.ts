import { expect, test } from 'bun:test';
import { cutText } from './cut-text.ts';

test('it keeps a text at the limit as it is', () => {
  expect(cutText('a'.repeat(1000), 1000)).toBe('a'.repeat(1000));
});

test('it keeps the start of a longer text, and says how long it was', () => {
  expect(cutText('a'.repeat(2000), 1000)).toBe(
    `${'a'.repeat(1000)}\n[the server sent 2,000 characters, and these are the first 1,000]`,
  );
});

test('it never cuts a character in half', () => {
  expect(cutText('abc\u{1F600}', 4)).toBe(
    'abc\n[the server sent 5 characters, and these are the first 4]',
  );
});

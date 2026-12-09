import { expect, test } from 'bun:test';
import { countInputBytes } from './count-input-bytes';
import { serializeInput } from './serialize-input';

test('it counts a character outside ASCII as its UTF-8 bytes', () => {
  expect(countInputBytes(serializeInput('é'))).toBe(4);
});

test('it counts an ASCII text as one byte a character', () => {
  expect(countInputBytes(serializeInput({ text: 'kale' }))).toBe(15);
});

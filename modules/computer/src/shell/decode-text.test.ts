import { expect, test } from 'bun:test';
import { decodeText } from './decode-text.ts';

test.each([
  ['words', new TextEncoder().encode('tide\u{1F30A}'), 'tide\u{1F30A}'],
  ['an empty file', new Uint8Array(), ''],
  ['bytes that are no UTF-8', new Uint8Array([0xff, 0xd8, 0xff]), null],
  ['a file with a zero byte', new Uint8Array([0x74, 0x00, 0x69]), null],
])('it reads %s', (_case, bytes, expected) => {
  expect(decodeText(bytes)).toBe(expected);
});

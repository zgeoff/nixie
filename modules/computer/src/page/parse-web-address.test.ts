import { expect, test } from 'bun:test';
import { parseWebAddress } from './parse-web-address.ts';

test.each([
  ['https://tide.example/a b', 'https://tide.example/a%20b'],
  [' HTTPS://Tide.Example ', 'https://tide.example/'],
  ['http://0x7f.1/', 'http://127.0.0.1/'],
  ['https://name:word@tide.example/', null],
  ['tide.example', null],
  ['file:///etc/passwd', null],
  ['data:text/html,tide', null],
])('it reads %p as %p', (text, expected) => {
  expect(parseWebAddress(text)).toBe(expected);
});

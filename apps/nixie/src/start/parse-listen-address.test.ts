import { expect, test } from 'bun:test';
import { parseListenAddress } from './parse-listen-address.ts';

test.each([
  ['127.0.0.1', '127.0.0.1'],
  ['0.0.0.0', '0.0.0.0'],
  [' 192.0.2.7 ', '192.0.2.7'],
  ['::', '::'],
  ['::1', '::1'],
  ['192.0.2.7:8080', null],
  ['192.0.2.0/24', null],
  ['shed.example', null],
  ['localhost', null],
  ['', null],
])('it reads %p as %p', (text, address) => {
  expect(parseListenAddress(text)).toBe(address);
});

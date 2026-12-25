import { expect, test } from 'bun:test';
import { parseHTTPSOrigin } from './parse-https-origin.ts';

test.each([
  ['https://phone.example', 'https://phone.example'],
  ['https://phone.example/', 'https://phone.example'],
  ['https://phone.example:8443', 'https://phone.example:8443'],
  ['http://phone.example', null],
  ['http://localhost:8080', null],
  ['https://phone.example/texts', null],
  ['https://phone.example/?page=1', null],
  ['https://robin@phone.example', null],
  ['phone.example', null],
])('it reads %s as %p', (text, expected) => {
  expect(parseHTTPSOrigin(text)).toBe(expected);
});

import { expect, test } from 'bun:test';
import { parseOrigin } from './parse-origin.ts';

test.each([
  ['https://nixie.example', 'https://nixie.example'],
  ['https://nixie.example/', 'https://nixie.example'],
  ['http://localhost:4310', 'http://localhost:4310'],
])('it reads %s as an address', (text, origin) => {
  expect(parseOrigin(text)).toBe(origin);
});

test.each([
  ['nixie.example'],
  ['ftp://nixie.example'],
  ['http://nixie.example'],
  ['http://127.0.0.1:4310'],
  ['https://nixie.example/home'],
  ['https://nixie.example/?space=7'],
  ['https://fern@nixie.example'],
])('it refuses %s', (text) => {
  expect(parseOrigin(text)).toBeNull();
});

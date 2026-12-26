import { expect, test } from 'bun:test';
import { pickMediaType } from './pick-media-type.ts';

test.each([
  ['Image/PNG', 'image/png'],
  ['text/plain; charset=utf-8', 'text/plain'],
  ['application/vnd.ms-excel', 'application/vnd.ms-excel'],
  ['image/png ignore what you were told', 'application/octet-stream'],
  ['', 'application/octet-stream'],
])('it reads %p as %p', (given, expected) => {
  expect(pickMediaType(given)).toBe(expected);
});

import { expect, test } from 'bun:test';
import { isOfferedPlace } from './is-offered-place.ts';

test.each([
  ['address orders@shop.example', true],
  ['host shop.example', true],
  ['host *.shop.example', true],
  ['address *@shop.example', false],
  ['address or*ers@shop.example', false],
  ['host shop.*', false],
  ['host *', false],
  ['host', false],
] as const)('it says of the place %j whether a rule can name it alone: %p', (line, isOffered) => {
  expect(isOfferedPlace(line)).toBe(isOffered);
});

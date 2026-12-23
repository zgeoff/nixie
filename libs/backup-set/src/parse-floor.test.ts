import { expect, test } from 'bun:test';
import { parseFloor } from './parse-floor.ts';

test('it reads the number of a floor', () => {
  expect(parseFloor('{"format":1,"set":41}')).toBe(41);
});

test.each([
  ['cut short', '{"format":1,"se'],
  ['of another format', '{"format":2,"set":41}'],
  ['with no number', '{"format":1}'],
])('it reads no number from a floor %s', (_name, text) => {
  expect(parseFloor(text)).toBeNull();
});

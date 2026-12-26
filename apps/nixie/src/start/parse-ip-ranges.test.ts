import { expect, test } from 'bun:test';
import { parseIPRanges } from './parse-ip-ranges.ts';

test.each([
  ['203.0.113.7/24, 2001:db8::7/64', ['203.0.113.7/24', '2001:db8::7/64']],
  ['198.51.100.0/24 192.0.2.9', ['198.51.100.0/24', '192.0.2.9']],
  [' , ', []],
])('it reads the ranges in %p', (text, ranges) => {
  expect(parseIPRanges(text)).toStrictEqual(ranges);
});

test.each(['host.example', '203.0.113.7 198.51.100.0/33'])('it refuses %p', (text) => {
  expect(parseIPRanges(text)).toBeNull();
});

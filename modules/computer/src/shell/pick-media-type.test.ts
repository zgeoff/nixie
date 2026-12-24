import { expect, test } from 'bun:test';
import { pickMediaType } from './pick-media-type.ts';

test.each([
  ['report.pdf', 'application/pdf'],
  ['Report.PDF', 'application/pdf'],
  ['notes', 'application/octet-stream'],
  ['x.constructor', 'application/octet-stream'],
])('it picks the type of %s', (name, expected) => {
  expect(pickMediaType(name)).toBe(expected);
});

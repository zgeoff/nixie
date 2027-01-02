import { expect, test } from 'bun:test';
import { describeMediaType } from './describe-media-type.ts';

test.each([
  ['text/csv', 'csv'],
  ['image/svg+xml', 'svg'],
  ['binary', 'binary'],
  ['application/octet-stream', 'Binary file'],
  ['', 'Unknown type'],
])('it shows %s as %s', (mediaType, expected) => {
  expect(describeMediaType(mediaType)).toBe(expected);
});

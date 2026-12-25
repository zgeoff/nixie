import { expect, test } from 'bun:test';
import { describeMediaType } from './describe-media-type.ts';

test.each([
  ['text/csv', 'csv'],
  ['image/svg+xml', 'svg'],
  ['binary', 'binary'],
])('it shows %s as %s', (mediaType, expected) => {
  expect(describeMediaType(mediaType)).toBe(expected);
});

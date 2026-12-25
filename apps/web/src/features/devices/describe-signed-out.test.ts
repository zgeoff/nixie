import { expect, test } from 'bun:test';
import { describeSignedOut } from './describe-signed-out.ts';

test.each([
  { ended: [], sentence: 'It was signed out already.' },
  { ended: ['Phone', null], sentence: 'Signed out “Phone” and a browser with no name.' },
])('it says "$sentence"', (row) => {
  expect(describeSignedOut(row.ended)).toBe(row.sentence);
});

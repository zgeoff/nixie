import { expect, test } from 'bun:test';
import { readSignInReturn } from './read-sign-in-return';

test.each([
  { fragment: '#state=abc&code=4%2F0Ab', expected: { state: 'abc', code: '4/0Ab' } },
  { fragment: 'state=abc&code=4%2F0Ab', expected: { state: 'abc', code: '4/0Ab' } },
  { fragment: '#state=abc', expected: null },
  { fragment: '#code=4%2F0Ab', expected: null },
  { fragment: '#state=&code=4%2F0Ab', expected: null },
  { fragment: '', expected: null },
])('#readSignInReturn reads $fragment as $expected', (row) => {
  expect(readSignInReturn(row.fragment)).toStrictEqual(row.expected);
});

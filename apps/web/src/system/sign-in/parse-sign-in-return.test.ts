import { expect, test } from 'bun:test';
import { parseSignInReturn } from './parse-sign-in-return.ts';

test('it reads what the service sent, and null for what it left out', () => {
  expect(
    parseSignInReturn('#state=s1&code=4%2F0Ab&iss=https%3A%2F%2Faccounts.example'),
  ).toStrictEqual({ state: 's1', code: '4/0Ab', error: null, issuer: 'https://accounts.example' });
});

test.each(['', '#', '#code=c1', '#state=&code=c1'])('it reads %p as no return', (fragment) => {
  expect(parseSignInReturn(fragment)).toBeNull();
});

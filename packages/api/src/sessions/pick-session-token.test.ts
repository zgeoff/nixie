import { expect, test } from 'bun:test';
import { pickSessionToken } from './pick-session-token.ts';

test.each([
  {
    name: 'a bearer token',
    headers: { authorization: 'Bearer tok-1' },
    expected: { token: 'tok-1', source: 'bearer' },
  },
  {
    name: 'the session cookie among others',
    headers: { cookie: 'theme=dark; nixie_session=tok-2; lang=en' },
    expected: { token: 'tok-2', source: 'cookie' },
  },
  {
    name: 'both, preferring the bearer token',
    headers: { authorization: 'Bearer tok-1', cookie: 'nixie_session=tok-2' },
    expected: { token: 'tok-1', source: 'bearer' },
  },
  { name: 'an empty cookie', headers: { cookie: 'nixie_session=' }, expected: null },
  {
    name: 'a cookie with a longer name',
    headers: { cookie: 'nixie_session_old=tok-3' },
    expected: null,
  },
  { name: 'another scheme', headers: { authorization: 'Basic dXNlcg==' }, expected: null },
  { name: 'no header', headers: {}, expected: null },
])('it reads $name', (row) => {
  expect(pickSessionToken(new Headers(row.headers))).toStrictEqual(row.expected);
});

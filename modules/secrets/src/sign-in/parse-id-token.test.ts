import { expect, test } from 'bun:test';
import { buildIDToken } from '../test-utils/build-id-token.ts';
import { parseIDToken } from './parse-id-token.ts';

test('it checks the issuer of an ID token before it reads the claims', () => {
  const token = buildIDToken({
    iss: 'https://elsewhere.test',
    aud: 'nixie-garden',
    exp: 600,
    sub: 42,
  });

  const parsed = parseIDToken(token, {
    issuer: 'https://accounts.test',
    audience: 'nixie-garden',
    nowMs: 0,
  });

  expect(parsed).toStrictEqual({ kind: 'wrong-issuer' });
});

test.each([
  { problem: 'another audience', claims: { aud: 'nixie-orchard' } },
  { problem: 'an end that has passed', claims: { exp: 60 } },
  { problem: 'no subject', claims: { sub: '' } },
])('it reads no account from an ID token with $problem', (row) => {
  const token = buildIDToken({
    iss: 'https://accounts.test',
    aud: 'nixie-garden',
    exp: 600,
    sub: 'fern-7',
    ...row.claims,
  });

  const parsed = parseIDToken(token, {
    issuer: 'https://accounts.test',
    audience: 'nixie-garden',
    nowMs: 60_000,
  });

  expect(parsed).toStrictEqual({ kind: 'invalid' });
});

test('it reads the account of an ID token for several clients', () => {
  const token = buildIDToken({
    iss: 'https://accounts.test',
    aud: ['nixie-orchard', 'nixie-garden'],
    exp: 600,
    sub: 'fern-7',
    email: 'fern@garden.test',
  });

  const parsed = parseIDToken(token, {
    issuer: 'https://accounts.test',
    audience: 'nixie-garden',
    nowMs: 0,
  });

  expect(parsed).toStrictEqual({
    kind: 'account',
    subject: 'fern-7',
    email: 'fern@garden.test',
  });
});

test('it reads no account from text that is no token', () => {
  const parsed = parseIDToken('marrow', {
    issuer: 'https://accounts.test',
    audience: 'nixie-garden',
    nowMs: 0,
  });

  expect(parsed).toStrictEqual({ kind: 'invalid' });
});

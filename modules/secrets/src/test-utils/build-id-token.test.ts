import { expect, test } from 'bun:test';
import { parseIDToken } from '../sign-in/parse-id-token.ts';
import { buildIDToken } from './build-id-token.ts';

test('it builds a token that reads back as the account in its claims', () => {
  const token = buildIDToken({
    iss: 'https://accounts.test',
    aud: 'nixie-garden',
    exp: 60,
    sub: 'fern-7',
  });

  const parsed = parseIDToken(token, {
    issuer: 'https://accounts.test',
    audience: 'nixie-garden',
    nowMs: 0,
  });

  expect(parsed).toStrictEqual({ kind: 'account', subject: 'fern-7', email: null });
});

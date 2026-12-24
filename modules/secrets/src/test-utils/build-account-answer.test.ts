import { expect, test } from 'bun:test';
import { parseTokenAnswer } from '../sign-in/parse-token-answer.ts';
import { buildAccountAnswer } from './build-account-answer.ts';

test('it builds an answer that nixie reads as a lasting sign-in to the account', async () => {
  const answer = buildAccountAnswer('fern', 'refresh-fern-1');

  const body: unknown = await answer.json();

  const parsed = parseTokenAnswer(
    { status: 200, isOK: true, body },
    {
      clientID: 'nixie-garden',
      provider: {
        authorizeURL: 'https://accounts.test/auth',
        tokenURL: 'https://accounts.test/token',
        issuer: 'https://accounts.test',
      },
      scopes: ['beds.read'],
    },
    0,
  );

  expect(parsed).toStrictEqual({
    kind: 'tokens',
    refreshToken: 'refresh-fern-1',
    account: { subject: 'fern', email: 'fern@garden.test' },
    scopes: ['beds.read'],
    endsAtMs: null,
  });
});

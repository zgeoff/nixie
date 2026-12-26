import { expect, test } from 'bun:test';
import { pickReturnRefusal } from './pick-return-refusal.ts';

test.each([
  {
    title: 'a code from the issuer of the provider',
    provider: { issuer: 'https://accounts.test' },
    asked: { issuer: 'https://accounts.test' },
    expected: null,
  },
  {
    title: 'a code from another issuer',
    provider: { issuer: 'https://accounts.test' },
    asked: { issuer: 'https://elsewhere.test' },
    expected: 'wrong-issuer',
  },
  {
    title: 'a code from no issuer',
    provider: { issuer: 'https://accounts.test' },
    asked: { issuer: null },
    expected: 'wrong-issuer',
  },
  {
    title: 'a code from no issuer, of a provider that names none',
    provider: { issuer: 'https://accounts.test', namesNoIssuer: true },
    asked: { issuer: null },
    expected: null,
  },
  {
    title: 'a code from an issuer, of a provider that says it names none',
    provider: { namesNoIssuer: true },
    asked: { issuer: 'https://elsewhere.test' },
    expected: 'wrong-issuer',
  },
  {
    title: 'an error from another issuer',
    provider: { issuer: 'https://accounts.test' },
    asked: { issuer: 'https://elsewhere.test', code: null, error: 'access_denied' },
    expected: 'wrong-issuer',
  },
  {
    title: 'your own no',
    provider: { issuer: 'https://accounts.test' },
    asked: { issuer: 'https://accounts.test', code: null, error: 'access_denied' },
    expected: 'refused-by-you',
  },
  {
    title: 'any other error',
    provider: { issuer: 'https://accounts.test' },
    asked: { issuer: 'https://accounts.test', code: null, error: 'invalid_scope' },
    expected: 'provider-refused',
  },
  {
    title: 'neither a code nor an error',
    provider: { issuer: 'https://accounts.test' },
    asked: { issuer: 'https://accounts.test', code: null },
    expected: 'provider-refused',
  },
  {
    title: 'a code that came as the 10 minutes ended',
    provider: { issuer: 'https://accounts.test' },
    asked: { issuer: 'https://accounts.test' },
    nowMs: 600_000,
    expected: 'expired',
  },
] as const)('it judges $title as $expected', (row) => {
  const refusal = pickReturnRefusal({
    asked: { code: 'code-1', error: null, ...row.asked },
    provider: {
      authorizeURL: 'https://accounts.test/auth',
      tokenURL: 'https://accounts.test/token',
      ...row.provider,
    },
    expiresAtMs: 600_000,
    nowMs: 'nowMs' in row ? row.nowMs : 599_999,
  });

  expect(refusal).toBe(row.expected);
});

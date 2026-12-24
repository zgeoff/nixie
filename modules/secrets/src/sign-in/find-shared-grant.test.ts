import { expect, test } from 'bun:test';
import type { KeptSignIn } from '../service/attach-use.ts';
import { parseSecretRef } from '../stored/secrets-for.ts';
import { findSharedGrant } from './find-shared-grant.ts';

test.each([
  {
    title: 'the same account and client',
    own: { account: { issuer: 'https://accounts.test', subject: 'fern-7' } },
    expected: 'post/mail/r2',
  },
  {
    title: 'another client',
    own: {
      account: { issuer: 'https://accounts.test', subject: 'fern-7' },
      clientID: 'nixie-orchard',
    },
    expected: null,
  },
  {
    title: 'another account',
    own: { account: { issuer: 'https://accounts.test', subject: 'moss-2' } },
    expected: null,
  },
  {
    title: 'the same subject at another issuer',
    own: { account: { issuer: 'https://elsewhere.test', subject: 'fern-7' } },
    expected: null,
  },
  { title: 'an account that nobody knows', own: {}, expected: null },
  {
    title: 'an ended sign-in',
    own: { account: { issuer: 'https://accounts.test', subject: 'fern-7' } },
    isEnded: true,
    expected: null,
  },
])('it finds what shares a grant for a sign-in with $title', (row) => {
  const ref = parseSecretRef('post/mail/r2');

  const signIn: KeptSignIn = {
    tokenURL: 'https://accounts.test/token',
    origins: ['https://accounts.test'],
    clientID: 'nixie-garden',
    ...row.own,
  };

  const shared: string | null = findSharedGrant(
    {
      kept: [
        { ref: parseSecretRef('post/mail/r1'), isEnded: false },
        { ref, isEnded: row.isEnded ?? false },
      ],
      removing: [],
      sites: new Map([
        [
          'post/mail/r1',
          {
            kind: 'own',
            signIn: {
              ...signIn,
              account: { issuer: 'https://accounts.test', subject: 'fern-7' },
              clientID: 'nixie-garden',
            },
          },
        ],
        [ref, { kind: 'own', signIn }],
      ]),
    },
    { clientID: 'nixie-garden', account: { issuer: 'https://accounts.test', subject: 'fern-7' } },
    'post/mail/r1',
  );

  expect(shared).toBe(row.expected);
});

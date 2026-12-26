import { expect, test } from 'bun:test';
import { parseSecretRef } from '../stored/secrets-for.ts';
import { collectSignInRenewals } from './collect-sign-in-renewals.ts';

test.each([
  {
    title: 'a sign-in put less than 7 days ago',
    kept: { renewedAtMs: 1000, isEnded: false },
    sites: { kind: 'default' },
    holder: {
      type: 'mail',
      signIn: { tokenURL: 'https://a.test/token', origins: ['https://a.test'], clientID: 'c1' },
    },
    retries: [],
    expected: { due: [], nextAtMs: 604_801_000 },
  },
  {
    title: 'a sign-in renewed 7 days ago',
    kept: { renewedAtMs: 0, isEnded: false },
    sites: { kind: 'default' },
    holder: {
      type: 'mail',
      signIn: { tokenURL: 'https://a.test/token', origins: ['https://a.test'], clientID: 'c1' },
    },
    retries: [],
    expected: { due: ['post/mail/r1'], nextAtMs: 604_800_000 },
  },
  {
    title: 'a sign-in of its own under a feature that has none',
    kept: { renewedAtMs: 0, isEnded: false },
    sites: {
      kind: 'own',
      signIn: { tokenURL: 'https://a.test/token', origins: ['https://a.test'], clientID: 'c1' },
    },
    holder: { type: 'mail' },
    retries: [],
    expected: { due: ['post/mail/r1'], nextAtMs: 604_800_000 },
  },
  {
    title: 'a sign-in whose last renewal failed a minute ago',
    kept: { renewedAtMs: 0, isEnded: false },
    sites: { kind: 'default' },
    holder: {
      type: 'mail',
      signIn: { tokenURL: 'https://a.test/token', origins: ['https://a.test'], clientID: 'c1' },
    },
    retries: [{ failures: 1, retryAtMs: 604_830_000 }],
    expected: { due: [], nextAtMs: 604_830_000 },
  },
  {
    title: 'a sign-in that keeps failing, once its pause is over',
    kept: { renewedAtMs: 604_000_000, isEnded: false },
    sites: { kind: 'default' },
    holder: {
      type: 'mail',
      signIn: { tokenURL: 'https://a.test/token', origins: ['https://a.test'], clientID: 'c1' },
    },
    retries: [{ failures: 3, retryAtMs: 604_800_000 }],
    isFailing: true,
    expected: { due: ['post/mail/r1'], nextAtMs: 604_800_000 },
  },
  {
    title: 'a sign-in the provider ended',
    kept: { renewedAtMs: 0, isEnded: true },
    sites: { kind: 'default' },
    holder: {
      type: 'mail',
      signIn: { tokenURL: 'https://a.test/token', origins: ['https://a.test'], clientID: 'c1' },
    },
    retries: [],
    expected: { due: [], nextAtMs: null },
  },
  {
    title: 'a secret with no sign-in',
    kept: { renewedAtMs: 0, isEnded: false },
    sites: { kind: 'default' },
    holder: { type: 'mail' },
    retries: [],
    expected: { due: [], nextAtMs: null },
  },
  {
    title: 'a sign-in whose sites nixie can no longer read',
    kept: { renewedAtMs: 0, isEnded: false },
    sites: { kind: 'lost' },
    holder: {
      type: 'mail',
      signIn: { tokenURL: 'https://a.test/token', origins: ['https://a.test'], clientID: 'c1' },
    },
    retries: [],
    expected: { due: [], nextAtMs: null },
  },
] as const)('it renews $title as its time says', (row) => {
  const ref = parseSecretRef('post/mail/r1');

  const failing = new Set([ref].filter(() => 'isFailing' in row));

  const renewals = collectSignInRenewals({
    kept: [{ ref, ...row.kept }],
    sites: new Map([[ref, row.sites]]),
    holders: new Map([['post/mail/', row.holder]]),
    retries: new Map(row.retries.map((retry) => [ref, retry])),
    failing,
    nowMs: 604_800_000,
  });

  expect({
    due: renewals.due.map((due): string => due.ref),
    nextAtMs: renewals.nextAtMs,
  }).toStrictEqual({ due: [...row.expected.due], nextAtMs: row.expected.nextAtMs });
});

test('it leaves alone a sign-in whose feature is gone', () => {
  const ref = parseSecretRef('gone/mail/r1');

  const renewals = collectSignInRenewals({
    kept: [{ ref, renewedAtMs: 0, isEnded: false }],
    sites: new Map([
      [
        ref,
        {
          kind: 'own',
          signIn: { tokenURL: 'https://a.test/token', origins: ['https://a.test'], clientID: 'c1' },
        },
      ],
    ]),
    holders: new Map([['post/mail/', { type: 'mail' }]]),
    retries: new Map(),
    failing: new Set(),
    nowMs: 604_800_000,
  });

  expect(renewals).toStrictEqual({ due: [], nextAtMs: null });
});

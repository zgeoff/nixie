import { expect, test } from 'bun:test';
import { pickAccountBadge } from './pick-account-badge.ts';
import { buildMockConnection } from './test-utils/build-mock-connection.ts';

test.each([
  [{}, null],
  [{ state: 'ended' }, { tone: 'pink', text: 'Sign-in ended' }],
  [
    { state: 'ended', signIn: { state: 'waiting', endsAtMs: 1_900_000_000_000, reason: null } },
    { tone: 'pink', text: 'Waiting for sign-in' },
  ],
  [{ state: 'key-refused' }, { tone: 'pink', text: 'Token refused' }],
  [
    {
      state: 'not-connected',
      signIn: { state: 'failed', endsAtMs: null, reason: 'No codes now.' },
    },
    { tone: 'pink', text: 'Sign-in failed' },
  ],
  [{ state: 'not-connected' }, { tone: 'pink', text: 'Not connected' }],
  [
    { catalogues: [{ purpose: 'pictures', isStale: true, models: [] }] },
    { tone: 'yellow', text: 'Old model list' },
  ],
] as const)('it marks %j', (standing, badge) => {
  expect(pickAccountBadge(buildMockConnection(standing), 'Token')).toStrictEqual(badge);
});

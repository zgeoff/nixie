import { expect, test } from 'bun:test';
import { buildConnectedServer, buildSignInAccess } from '../test-utils/build-connected-server.ts';
import { findTrouble } from './find-trouble.ts';

test('it finds none for a server that answers, and for one that is gone', () => {
  const times = new Map([['server-1', { listedAtMs: 1000, retry: null }]]);

  expect([
    findTrouble(buildConnectedServer(), times, 5000),
    findTrouble(null, times, 5000),
  ]).toStrictEqual([null, null]);
});

test.each([
  ['is still to come', 8999, { why: 'unreachable', nextTryAtMs: 9000 }],
  ['is due', 9000, null],
] as const)(
  'it answers for a server whose last listing failed, when the next try %s',
  (_name, nowMs, trouble) => {
    const retry = { failures: 1, error: 'refused', retryAtMs: 9000 };

    const times = new Map([['server-1', { listedAtMs: null, retry }]]);

    expect(findTrouble(buildConnectedServer(), times, nowMs)).toStrictEqual(trouble);
  },
);

test('it asks for a sign-in that ended, whatever the last listing said', () => {
  const retry = { failures: 1, error: 'refused', retryAtMs: 9000 };
  const access = buildSignInAccess({ tokenRef: 'token-1', isEnded: true });

  const trouble = findTrouble(
    buildConnectedServer({ access }),
    new Map([['server-1', { listedAtMs: null, retry }]]),
    5000,
  );

  expect(trouble).toStrictEqual({ why: 'needs-sign-in', nextTryAtMs: null });
});

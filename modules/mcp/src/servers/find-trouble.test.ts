import { expect, test } from 'bun:test';
import { buildConnectedServer, buildSignInAccess } from '../test-utils/build-connected-server.ts';
import { findTrouble } from './find-trouble.ts';

test('it finds none for a server that answers, and for one that is gone', () => {
  const times = new Map([['server-1', { listedAtMs: 1000, retry: null }]]);

  expect([findTrouble(buildConnectedServer(), times), findTrouble(null, times)]).toStrictEqual([
    null,
    null,
  ]);
});

test('it says when nixie tries a server again whose last listing failed', () => {
  const retry = { failures: 1, error: 'refused', retryAtMs: 9000 };

  const times = new Map([['server-1', { listedAtMs: null, retry }]]);

  expect(findTrouble(buildConnectedServer(), times)).toStrictEqual({
    why: 'unreachable',
    nextTryAtMs: 9000,
  });
});

test('it asks for a sign-in that ended, whatever the last listing said', () => {
  const retry = { failures: 1, error: 'refused', retryAtMs: 9000 };
  const access = buildSignInAccess({ tokenRef: 'token-1', isEnded: true });

  const trouble = findTrouble(
    buildConnectedServer({ access }),
    new Map([['server-1', { listedAtMs: null, retry }]]),
  );

  expect(trouble).toStrictEqual({ why: 'needs-sign-in', nextTryAtMs: null });
});

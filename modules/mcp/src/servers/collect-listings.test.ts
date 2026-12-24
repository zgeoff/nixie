import { expect, test } from 'bun:test';
import { buildConnectedServer, buildSignInAccess } from '../test-utils/build-connected-server.ts';
import { collectListings } from './collect-listings.ts';

test('it has a server that was not asked yet due at once, beside one that waits after a failure', () => {
  const waits = buildConnectedServer({ id: 'waits' });
  const fresh = buildConnectedServer({ id: 'fresh' });

  const times = new Map([
    ['waits', { listedAtMs: null, retry: { failures: 1, error: 'refused', retryAtMs: 9000 } }],
  ]);

  expect(collectListings([waits, fresh], times, 5000)).toStrictEqual({
    due: [fresh],
    later: [{ server: waits, atMs: 9000 }],
    nextAtMs: 5000,
  });
});

test('it has a server that failed due once its own wait is over', () => {
  const server = buildConnectedServer({ id: 'first' });

  const times = new Map([
    ['first', { listedAtMs: null, retry: { failures: 1, error: 'refused', retryAtMs: 5000 } }],
  ]);

  expect(collectListings([server], times, 5000).due).toStrictEqual([server]);
});

test('it leaves a server alone until a minute after its listing, and starts a round for it after an hour', () => {
  const server = buildConnectedServer({ id: 'listed' });

  const times = new Map([['listed', { listedAtMs: 1000, retry: null }]]);

  expect(collectListings([server], times, 60_999)).toStrictEqual({
    due: [],
    later: [{ server, atMs: 3_601_000 }],
    nextAtMs: 3_601_000,
  });
});

test('it has a listed server due in a round that begins a minute later', () => {
  const server = buildConnectedServer({ id: 'listed' });

  const times = new Map([['listed', { listedAtMs: 1000, retry: null }]]);

  expect(collectListings([server], times, 61_000).due).toStrictEqual([server]);
});

test('it never asks a server that needs a sign-in', () => {
  const server = buildConnectedServer({
    access: buildSignInAccess({ tokenRef: 'token-1', isEnded: true }),
  });

  expect(collectListings([server], new Map(), 5000)).toStrictEqual({
    due: [],
    later: [],
    nextAtMs: null,
  });
});

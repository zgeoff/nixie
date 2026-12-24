import { expect, test } from 'bun:test';
import type { ActionID } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import type { ConnectedServer } from '../types.ts';
import { collectListings } from './collect-listings.ts';

function setupTest() {
  const address = { url: 'https://shed.example/', origin: 'https://shed.example', path: '/' };

  const buildServer = (
    connectionID: string,
    tools: ConnectedServer['tools'] = null,
  ): ConnectedServer => ({
    name: connectionID,
    connectionID,
    connectedBy: toTagged<ActionID>('action-1'),
    address,
    keyRef: 'mcp/key/1',
    tools,
  });

  return { buildServer };
}

test('it has a server that never failed due at once, beside one that waits', () => {
  const ctx = setupTest();
  const waits = ctx.buildServer('waits');
  const fresh = ctx.buildServer('fresh');

  const retries = new Map([['waits', { failures: 1, error: 'refused', retryAtMs: 9000 }]]);

  expect(
    collectListings([waits, fresh, ctx.buildServer('listed', [])], retries, 5000),
  ).toStrictEqual({ due: [fresh], later: [{ server: waits, atMs: 9000 }], nextAtMs: 5000 });
});

test('it has a server that failed due once its own wait is over', () => {
  const ctx = setupTest();
  const first = ctx.buildServer('first');
  const second = ctx.buildServer('second');

  const retries = new Map([
    ['first', { failures: 1, error: 'refused', retryAtMs: 5000 }],
    ['second', { failures: 2, error: 'refused', retryAtMs: 9000 }],
  ]);

  expect(collectListings([first, second], retries, 5000)).toStrictEqual({
    due: [first],
    later: [{ server: second, atMs: 9000 }],
    nextAtMs: 5000,
  });
});

test('it has nothing due once each server is listed', () => {
  const ctx = setupTest();

  expect(collectListings([ctx.buildServer('listed', [])], new Map(), 5000)).toStrictEqual({
    due: [],
    later: [],
    nextAtMs: null,
  });
});

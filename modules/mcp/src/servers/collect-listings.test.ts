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
  const fresh = ctx.buildServer('fresh');
  const servers = [ctx.buildServer('waits'), fresh, ctx.buildServer('listed', [])];

  const retries = new Map([['waits', { failures: 1, retryAtMs: 9000, error: 'refused' }]]);

  expect(collectListings(servers, retries, 5000)).toStrictEqual({
    due: [fresh],
    nextAtMs: 5000,
    failures: ['refused'],
  });
});

test('it has a server that failed due once its own wait is over', () => {
  const ctx = setupTest();
  const first = ctx.buildServer('first');
  const second = ctx.buildServer('second');

  const retries = new Map([
    ['first', { failures: 1, retryAtMs: 5000, error: 'refused' }],
    ['second', { failures: 2, retryAtMs: 9000, error: 'late' }],
  ]);

  expect(collectListings([first, second], retries, 5000)).toStrictEqual({
    due: [first],
    nextAtMs: 5000,
    failures: ['refused', 'late'],
  });
});

test('it has nothing due once each server is listed', () => {
  const ctx = setupTest();

  expect(collectListings([ctx.buildServer('listed', [])], new Map(), 5000)).toStrictEqual({
    due: [],
    nextAtMs: null,
    failures: [],
  });
});

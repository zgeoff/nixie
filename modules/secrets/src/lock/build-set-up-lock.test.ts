import { expect, test } from 'bun:test';
import { startLockHost } from '../test-utils/start-lock-host.ts';
import { createTestLockClient } from './cipher/test-utils/create-test-lock-client.ts';

test('it makes no second key pair while the store lacks the row of the first, which the next start brings back', async () => {
  const host = await startLockHost();

  host.live.add('fern');

  await host.setUp(createTestLockClient(), 'fern', 'code-moss');
  await host.skipPair();

  const again = await host.setUp(createTestLockClient(), 'fern', 'code-reed');

  await host.restart();

  const rows = await host.readPairRows();

  expect({ again, rows }).toMatchObject({
    again: { kind: 'refused', refusal: { kind: 'missing-record' } },
    rows: { pairs: 1, recovery: 1, copies: 1 },
  });
});

test('it sets up locks while only a projection that tells nothing of them lacks an event', async () => {
  const host = await startLockHost();

  host.live.add('fern');

  await host.markProjection('sites');

  const setUp = await host.setUp(createTestLockClient(), 'fern', 'code-moss');

  expect(setUp.kind).toBe('done');
});

import { expect, test } from 'bun:test';
import { createTestLockClient } from '../lock/cipher/test-utils/create-test-lock-client.ts';
import { seedSkippedPair } from './seed-skipped-pair.ts';
import { startLockHost } from './start-lock-host.ts';

test('it takes the row of the key pair until a start rebuilds it', async () => {
  const host = await startLockHost();

  host.live.add('fern');

  await host.setUp(createTestLockClient(), 'fern', 'code-moss');

  await seedSkippedPair(host.testHost.store);

  const skipped = await host.readPairRows();

  await host.restart();

  const rebuilt = await host.readPairRows();

  expect({ skipped, rebuilt }).toStrictEqual({
    skipped: { pairs: 0, recovery: 1, copies: 1 },
    rebuilt: { pairs: 1, recovery: 1, copies: 1 },
  });
});

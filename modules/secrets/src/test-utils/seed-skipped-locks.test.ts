import { expect, test } from 'bun:test';
import { createTestLockClient } from '../lock/cipher/test-utils/create-test-lock-client.ts';
import { seedSkippedLocks } from './seed-skipped-locks.ts';
import { startLockHost } from './start-lock-host.ts';

test('it takes the row of each locked secret until a start rebuilds it', async () => {
  const host = await startLockHost();

  host.live.add('fern');

  await host.setUp(createTestLockClient(), 'fern', 'code-moss');

  const ref = await host.put('sow-deep-at-dawn');

  await host.put('water-at-dusk');
  await host.lock([ref]);

  await seedSkippedLocks(host.testHost.store);

  const skipped = await host.readLockedCount();

  await host.restart();

  const rebuilt = await host.readLockedCount();

  expect({ skipped, rebuilt }).toStrictEqual({ skipped: 0, rebuilt: 1 });
});

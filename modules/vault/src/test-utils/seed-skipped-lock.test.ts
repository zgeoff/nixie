import { expect, test } from 'bun:test';
import { createTestLockClient } from '../lock/cipher/test-utils/create-test-lock-client.ts';
import { seedSkippedLock } from './seed-skipped-lock.ts';
import { startLockHost } from './start-lock-host.ts';

test('it takes the row of one locked secret until a start rebuilds it', async () => {
  const host = await startLockHost();

  host.live.add('fern');

  await host.setUp(createTestLockClient(), 'fern', 'code-moss');

  const gate = await host.put('sow-deep-at-dawn');
  const door = await host.put('water-at-dusk');

  await host.lock([gate, door]);

  await seedSkippedLock(host.testHost.store, gate);

  const skipped = await host.readLockedCount();

  await host.restart();

  const rebuilt = await host.readLockedCount();

  expect({ skipped, rebuilt }).toStrictEqual({ skipped: 1, rebuilt: 2 });
});

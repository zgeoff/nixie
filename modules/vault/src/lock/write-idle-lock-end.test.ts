import { expect, test } from 'bun:test';
import { startLockHost } from '../test-utils/start-lock-host.ts';
import { createTestLockClient } from './cipher/test-utils/create-test-lock-client.ts';

test('it keeps the key of a lock while the store lacks the row of a secret under it, which the next start brings back', async () => {
  const host = await startLockHost();

  host.live.add('fern');

  await host.setUp(createTestLockClient(), 'fern', 'code-moss');

  const gate = await host.put('sow-deep-at-dawn');
  const door = await host.put('water-at-dusk');

  await host.lock([gate, door]);
  await host.skipLockedSecret(door);
  await host.remove(gate);
  await host.restart();

  const keys = await host.readLockKeyCount();
  const locked = await host.readLockedCount();

  expect({ keys, locked }).toStrictEqual({ keys: 1, locked: 1 });
});

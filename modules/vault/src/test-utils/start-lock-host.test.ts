import { expect, test } from 'bun:test';
import { createTestLockClient } from '../lock/cipher/test-utils/create-test-lock-client.ts';
import { startLockHost } from './start-lock-host.ts';

test('it locks a password and unlocks it with the key that a tap opens', async () => {
  const host = await startLockHost();

  const client = createTestLockClient();

  host.live.add('fern');

  await host.setUp(client, 'fern', 'code-moss');

  const ref = await host.put('sow-deep-at-dawn');

  await host.lock([ref]);

  const unlocked = await host.actWithTap(client, 'fern', 'safe.unlock', { ref });
  const everything = await host.readEverything();

  expect({ unlocked, isReadable: everything.includes('sow-deep-at-dawn') }).toMatchObject({
    unlocked: { run: { kind: 'ran' }, result: { kind: 'done', value: { ref } } },
    isReadable: true,
  });
});

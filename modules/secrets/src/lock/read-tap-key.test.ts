import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startLockHost } from '../test-utils/start-lock-host.ts';
import { createTestLockClient } from './cipher/test-utils/create-test-lock-client.ts';
import { createTapKeys } from './create-tap-keys.ts';
import { readTapKey } from './read-tap-key.ts';

async function setupTest() {
  const started = await startLockHost();

  const owner = started.service.owner;

  invariant(owner !== undefined, 'the service owns its tables');

  const client = createTestLockClient();

  // only fern holds a copy of the lock's key
  started.live.add('fern');

  await started.setUp(client, 'fern', 'code-moss');

  const ref = await started.put('sow-deep-at-dawn');

  await started.lock([ref]);

  const actionID = await started.askUnlock(ref);

  const keys = createTapKeys(started.clock.now);

  return {
    bringKey: (passkeyID: string, fill: number) =>
      keys.hold({ lockID: 'lock-1', passkeyID, key: new Uint8Array(32).fill(fill) }, actionID),

    // Reads the key, and runs the given work once while it reads what the action works for.
    read: (duringRead: () => void) => {
      const pending = [duringRead];

      return started.testHost.read(owner, (tx) =>
        readTapKey(
          tx,
          {
            keys,
            reader: 'attempt',
            options: {
              isPasskeyLive: () => Promise.resolve(true),
              readAskedAction: () => Promise.resolve(null),
              readActionWork: () => {
                pending.pop()?.();

                return Promise.resolve({ cause: [], isEnded: false });
              },
            },
          },
          actionID,
          'lock-1',
        ),
      );
    },
  };
}

test('it gives no newer key of a passkey that opens nothing, which came while it checked an older one', async () => {
  const ctx = await setupTest();

  ctx.bringKey('fern', 7);

  const key = await ctx.read(() => {
    ctx.bringKey('reed', 8);
  });

  expect(key).toBeNull();
});

test('it gives the newer key of a passkey that opens the lock', async () => {
  const ctx = await setupTest();

  ctx.bringKey('fern', 7);

  const key = await ctx.read(() => {
    ctx.bringKey('fern', 9);
  });

  expect(key).toStrictEqual(new Uint8Array(32).fill(9));
});

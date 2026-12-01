import { expect, test } from 'bun:test';
import { withWriteTransaction } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import type { StoredPushTarget } from '../types';
import { buildPushSessionHook } from './build-push-session-hook';
import { createPushSubscriptions } from './create-push-subscriptions';
import { readPushSubscriptions } from './read-push-subscriptions';
import { writePushSubscription } from './write-push-subscription';

async function setupTest() {
  const testLog = await startTestLog();

  const subscriptions = createPushSubscriptions(testLog.writer);

  return {
    subscriptions,
    subscribe: (identityID: string, endpoint: string, auth: string) =>
      withWriteTransaction(testLog.writer, (tx) =>
        writePushSubscription(tx, {
          identityID,
          endpoint,
          p256dh: 'key',
          auth,
          nowMs: testLog.clock.now(),
        }),
      ),
    endSession: (identityID: string) =>
      withWriteTransaction(testLog.writer, (tx) =>
        buildPushSessionHook().onRevoked(tx, identityID),
      ),
    read: () => readPushSubscriptions(testLog.writer.db),
    removeStored: async (target: StoredPushTarget | undefined) => {
      if (target === undefined) {
        throw new Error('no subscription is stored');
      }

      await subscriptions.remove(target);
    },
    readKeys: async () => {
      const stored = await readPushSubscriptions(testLog.writer.db);

      return stored.map((target) => ({
        endpoint: target.endpoint,
        p256dh: target.p256dh,
        auth: target.auth,
      }));
    },
  };
}

test('#writePushSubscription replaces the keys of an endpoint that it already holds', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('session-a', 'https://push.example.test/a', 'old');
  await ctx.subscribe('session-a', 'https://push.example.test/a', 'new');

  const stored = await ctx.readKeys();

  expect(stored).toStrictEqual([
    { endpoint: 'https://push.example.test/a', p256dh: 'key', auth: 'new' },
  ]);
});

test('#remove takes one subscription away and keeps the others', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('session-a', 'https://push.example.test/a', 'one');
  await ctx.subscribe('session-b', 'https://push.example.test/b', 'two');

  const [first] = await ctx.read();

  await ctx.removeStored(first);

  const stored = await ctx.readKeys();

  expect(stored).toStrictEqual([
    { endpoint: 'https://push.example.test/b', p256dh: 'key', auth: 'two' },
  ]);
});

test('#remove keeps a subscription that replaced the removed one under the same endpoint and keys', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('session-a', 'https://push.example.test/a', 'same');

  const [old] = await ctx.read();

  await ctx.subscribe('session-b', 'https://push.example.test/a', 'same');
  await ctx.removeStored(old);

  const stored = await ctx.readKeys();

  expect(stored).toStrictEqual([
    { endpoint: 'https://push.example.test/a', p256dh: 'key', auth: 'same' },
  ]);
});

test('#buildPushSessionHook removes the subscriptions of a session that ends', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('session-a', 'https://push.example.test/a', 'one');
  await ctx.subscribe('session-b', 'https://push.example.test/b', 'two');
  await ctx.endSession('session-a');

  const stored = await ctx.readKeys();

  expect(stored).toStrictEqual([
    { endpoint: 'https://push.example.test/b', p256dh: 'key', auth: 'two' },
  ]);
});

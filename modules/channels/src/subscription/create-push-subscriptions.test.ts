import { expect, test } from 'bun:test';
import { withWriteTransaction } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import { buildPushSessionHook } from './build-push-session-hook';
import { createPushSubscriptions } from './create-push-subscriptions';
import { readPushSubscriptions } from './read-push-subscriptions';
import { writePushSubscription } from './write-push-subscription';

async function setupTest() {
  const testLog = await startTestLog();

  return {
    subscriptions: createPushSubscriptions(testLog.writer),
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
  };
}

test('#writePushSubscription replaces the keys of an endpoint that it already holds', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('session-a', 'https://push.example.test/a', 'old');
  await ctx.subscribe('session-a', 'https://push.example.test/a', 'new');

  const stored = await ctx.read();

  expect(stored).toStrictEqual([
    { endpoint: 'https://push.example.test/a', p256dh: 'key', auth: 'new' },
  ]);
});

test('#remove takes one subscription away and keeps the others', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('session-a', 'https://push.example.test/a', 'one');
  await ctx.subscribe('session-b', 'https://push.example.test/b', 'two');

  await ctx.subscriptions.remove({
    endpoint: 'https://push.example.test/a',
    p256dh: 'key',
    auth: 'one',
  });

  const stored = await ctx.read();

  expect(stored).toStrictEqual([
    { endpoint: 'https://push.example.test/b', p256dh: 'key', auth: 'two' },
  ]);
});

test('#remove keeps a subscription that replaced the removed one under the same endpoint', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('session-a', 'https://push.example.test/a', 'new');

  await ctx.subscriptions.remove({
    endpoint: 'https://push.example.test/a',
    p256dh: 'key',
    auth: 'old',
  });

  const stored = await ctx.read();

  expect(stored).toStrictEqual([
    { endpoint: 'https://push.example.test/a', p256dh: 'key', auth: 'new' },
  ]);
});

test('#buildPushSessionHook removes the subscriptions of a session that ends', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('session-a', 'https://push.example.test/a', 'one');
  await ctx.subscribe('session-b', 'https://push.example.test/b', 'two');
  await ctx.endSession('session-a');

  const stored = await ctx.read();

  expect(stored).toStrictEqual([
    { endpoint: 'https://push.example.test/b', p256dh: 'key', auth: 'two' },
  ]);
});

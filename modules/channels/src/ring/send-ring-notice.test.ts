import { expect, test } from 'bun:test';
import { withWriteTransaction } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import { createPushSubscriptions } from '../subscription/create-push-subscriptions';
import { readPushSubscriptions } from '../subscription/read-push-subscriptions';
import { writePushSubscription } from '../subscription/write-push-subscription';
import type { PushNotice, PushResult, PushTarget, StoredPushTarget } from '../types';
import { sendRingNotice } from './send-ring-notice';

async function setupTest() {
  const testLog = await startTestLog();

  const sent: { endpoint: string; notice: PushNotice }[] = [];

  const answers = new Map<string, PushResult>();

  const logged: string[] = [];
  const removal = { isBroken: false };
  const subscriptions = createPushSubscriptions(testLog.writer);

  // the ring's time left that the calls module reads just before the sends, which a test can turn
  // to null, a ring that must send nothing, while the subscriptions are read
  const ringing: { secondsLeft: number | null; secondsLeftAfterRead: number | null } = {
    secondsLeft: 45,
    secondsLeftAfterRead: 45,
  };

  const send = {
    sender: {
      send: (target: PushTarget, notice: PushNotice) => {
        sent.push({ endpoint: target.endpoint, notice });

        return Promise.resolve(answers.get(target.endpoint) ?? { status: 'sent' as const });
      },
    },

    // no real database failure reaches a removal after the read, so a broken removal throws
    subscriptions: {
      read: async () => {
        const read = await subscriptions.read();

        ringing.secondsLeft = ringing.secondsLeftAfterRead;

        return read;
      },
      remove: (target: StoredPushTarget) =>
        removal.isBroken
          ? Promise.reject(new Error('the database is locked'))
          : subscriptions.remove(target),
    },
    log: (event: string) => {
      logged.push(event);
    },
  };

  return {
    sent,
    logged,
    ring: (link: string) =>
      sendRingNotice(send, {
        link,
        readTimeToLiveSeconds: () => Promise.resolve(ringing.secondsLeft),
      }),

    // as when do not disturb turns on while the push reads the subscriptions
    holdRingDuringRead: () => {
      ringing.secondsLeftAfterRead = null;
    },
    breakRemovals: () => {
      removal.isBroken = true;
    },
    answerWith: (endpoint: string, result: PushResult) => {
      answers.set(endpoint, result);
    },
    subscribe: (endpoint: string) =>
      withWriteTransaction(testLog.writer, (tx) =>
        writePushSubscription(tx, {
          identityID: 'session-a',
          endpoint,
          p256dh: 'key',
          auth: 'secret',
          nowMs: testLog.clock.now(),
        }),
      ),
    readEndpoints: async () => {
      const targets = await readPushSubscriptions(testLog.writer.db);

      return targets.map((target) => target.endpoint);
    },
  };
}

test("it sends one loud ring notice with the link and the ring's time left to each subscription, and counts the sends", async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/phone');
  await ctx.subscribe('https://push.example.test/laptop');

  const reached = await ctx.ring('https://nixie.example.org/call?ring=cq4t7w');

  const notice = {
    level: 'loud',
    count: 0,
    sentence: 'ring',
    link: 'https://nixie.example.org/call?ring=cq4t7w',
    timeToLiveSeconds: 45,
  } as const;

  expect({ reached, sent: ctx.sent }).toStrictEqual({
    reached: 2,
    sent: [
      { endpoint: 'https://push.example.test/laptop', notice },
      { endpoint: 'https://push.example.test/phone', notice },
    ],
  });
});

test('it counts only the sends that a push service took, and removes a subscription that is gone', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/phone');
  await ctx.subscribe('https://push.example.test/laptop');

  ctx.answerWith('https://push.example.test/phone', { status: 'gone' });
  ctx.answerWith('https://push.example.test/laptop', { status: 'retry', afterMs: 1000 });

  const reached = await ctx.ring('https://nixie.example.org/call?ring=cq4t7w');
  const endpoints = await ctx.readEndpoints();

  expect({ reached, endpoints, sends: ctx.sent.length }).toStrictEqual({
    reached: 0,
    endpoints: ['https://push.example.test/laptop'],
    sends: 2,
  });
});

test('it counts the device it reached when removing a gone subscription fails', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/phone');
  await ctx.subscribe('https://push.example.test/laptop');

  ctx.answerWith('https://push.example.test/phone', { status: 'gone' });
  ctx.breakRemovals();

  const reached = await ctx.ring('https://nixie.example.org/call?ring=cq4t7w');

  expect({ reached, logged: ctx.logged }).toStrictEqual({
    reached: 1,
    logged: ['channels.subscription_remove_failed'],
  });
});

test('it sends nothing and reaches nobody when the ring is held while the subscriptions are read', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/phone');

  ctx.holdRingDuringRead();

  const reached = await ctx.ring('https://nixie.example.org/call?ring=cq4t7w');

  expect({ reached, sent: ctx.sent }).toStrictEqual({ reached: 0, sent: [] });
});

test('it reaches nobody with no subscription', async () => {
  const ctx = await setupTest();
  const reached = await ctx.ring('https://nixie.example.org/call?ring=cq4t7w');

  expect(reached).toBe(0);
});

import { expect, onTestFinished, test } from 'bun:test';
import { withWriteTransaction } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import { waitFor } from '@zgeoff/testing';
import { buildPushSessionHook } from '../subscription/build-push-session-hook';
import { createPushSubscriptions } from '../subscription/create-push-subscriptions';
import { readPushSubscriptions } from '../subscription/read-push-subscriptions';
import { writePushSubscription } from '../subscription/write-push-subscription';
import { buildRecordFeed } from '../test-utils/build-record-feed';
import type { PushNotice, PushResult, PushTarget } from '../types';
import type { NoticeRecord } from './pick-trigger';
import { startNotifier } from './start-notifier';

async function setupTest() {
  const batchMs = 30_000;
  const presenceMs = 120_000;

  const testLog = await startTestLog();

  const feed = buildRecordFeed();
  const sent: { endpoint: string; notice: PushNotice }[] = [];

  const answers = new Map<string, PushResult[]>();

  let stateReads = 0;

  const world: {
    count: number;
    isStopStanding: boolean;
    isPresent: boolean;
    isCallLive: boolean;
    quietEndMs: number | null;

    // runs once, as the notifier reads the quiet hours, so a record can arrive during the read
    onRead: (() => Promise<void>) | null;

    // runs on each read of what waits, with the number of the read, so a call can go live during
    // the read that the send itself makes
    onReadState: ((readNumber: number) => void) | null;

    // runs once, as a sender answers, so a device can subscribe again while its send is in flight
    onSend: (() => Promise<void>) | null;
  } = {
    count: 0,
    isStopStanding: false,
    isPresent: false,
    isCallLive: false,
    quietEndMs: null,
    onRead: null,
    onReadState: null,
    onSend: null,
  };

  const notifier = startNotifier({
    clock: testLog.clock,
    log: () => {},
    clientURL: 'https://nixie.example.org',
    presenceMs,
    batchMs,
    subscriptions: createPushSubscriptions(testLog.writer),
    followRecords: (signal) => feed.follow(signal),
    readState: () => {
      stateReads += 1;
      world.onReadState?.(stateReads);

      return Promise.resolve({ count: world.count, isStopStanding: world.isStopStanding });
    },
    isPresent: () => world.isPresent,
    readIsCallLive: () => Promise.resolve(world.isCallLive),
    readQuietEndMs: async () => {
      const onRead = world.onRead;

      world.onRead = null;

      await onRead?.();

      return world.quietEndMs;
    },
    sender: {
      send: async (target: PushTarget, notice: PushNotice) => {
        sent.push({ endpoint: target.endpoint, notice });

        const onSend = world.onSend;

        world.onSend = null;

        await onSend?.();

        return answers.get(target.endpoint)?.shift() ?? { status: 'sent' };
      },
    },
  });

  onTestFinished(() => notifier.stop());

  const memoryProposal: NoticeRecord = {
    kind: 'proposals.proposed',
    payload: { kind: 'memory_write', riskClass: 'routine' },
  };

  const alwaysAsk: NoticeRecord = {
    kind: 'proposals.proposed',
    payload: { kind: 'action', riskClass: 'always_ask' },
  };

  const unknownOutcome: NoticeRecord = { kind: 'action.outcome', payload: { status: 'unknown' } };

  return {
    batchMs,
    alwaysAsk,
    memoryProposal,
    unknownOutcome,
    clock: testLog.clock,
    sent,
    world,
    answerWith: (endpoint: string, results: PushResult[]) => {
      answers.set(endpoint, results);
    },
    subscribe: (endpoint: string, identityID = 'session-a') =>
      withWriteTransaction(testLog.writer, (tx) =>
        writePushSubscription(tx, {
          identityID,
          endpoint,
          p256dh: 'key',
          auth: 'secret',
          nowMs: testLog.clock.now(),
        }),
      ),
    write: (record: NoticeRecord) => {
      feed.write(record);
    },
    readHandledCount: () => feed.readHandledCount(),
    revoke: (identityID: string) =>
      withWriteTransaction(testLog.writer, (tx) =>
        buildPushSessionHook().onRevoked(tx, identityID),
      ),
    readEndpoints: async () => {
      const targets = await readPushSubscriptions(testLog.writer.db);

      return targets.map((target) => target.endpoint);
    },
    waitForSleep: () =>
      waitFor(() => {
        expect(testLog.clock.countPending()).toBe(1);
      }),
  };
}

test('it sends one loud notice to each subscription for the triggers of one window', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/a');
  await ctx.subscribe('https://push.example.test/b');

  ctx.world.count = 2;

  ctx.write(ctx.alwaysAsk);
  ctx.write(ctx.alwaysAsk);

  await ctx.waitForSleep();

  ctx.clock.advance(ctx.batchMs - 1);

  const before = ctx.sent.length;

  ctx.clock.advance(1);

  await waitFor(() => {
    expect(ctx.sent).toHaveLength(2);
  });

  expect([before, ctx.sent]).toStrictEqual([
    0,
    [
      {
        endpoint: 'https://push.example.test/a',
        notice: {
          level: 'loud',
          count: 2,
          sentence: 'items',
          link: 'https://nixie.example.org/proposals',
        },
      },
      {
        endpoint: 'https://push.example.test/b',
        notice: {
          level: 'loud',
          count: 2,
          sentence: 'items',
          link: 'https://nixie.example.org/proposals',
        },
      },
    ],
  ]);
});

test('it sends nothing for a record that changes no notice', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/a');

  ctx.write({ kind: 'device.shown', payload: {} });
  ctx.write(ctx.alwaysAsk);

  await ctx.waitForSleep();

  ctx.world.count = 0;

  ctx.clock.advance(ctx.batchMs);

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(0);
  });

  expect(ctx.sent).toStrictEqual([]);
});

test('it holds a loud notice back while a client shows nixie, then sends it', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/a');

  ctx.world.count = 1;
  ctx.world.isPresent = true;

  ctx.write(ctx.alwaysAsk);

  await ctx.waitForSleep();

  ctx.clock.advance(ctx.batchMs);

  await ctx.waitForSleep();

  const whilePresent = ctx.sent.length;

  ctx.world.isPresent = false;

  ctx.clock.advance(ctx.batchMs);

  await waitFor(() => {
    expect(ctx.sent).toHaveLength(1);
  });

  expect(whilePresent).toBe(0);
});

test('it holds a loud notice through quiet hours and sends it when they end', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/a');

  const quietEndMs = ctx.clock.now() + 3_600_000;

  ctx.world.count = 1;
  ctx.world.quietEndMs = quietEndMs;

  ctx.write(ctx.alwaysAsk);

  await ctx.waitForSleep();

  ctx.clock.advance(ctx.batchMs);

  await ctx.waitForSleep();

  const duringQuietHours = ctx.sent.length;

  ctx.world.quietEndMs = null;

  ctx.clock.advance(quietEndMs - ctx.clock.now());

  await waitFor(() => {
    expect(ctx.sent).toHaveLength(1);
  });

  expect(duringQuietHours).toBe(0);
});

test('it sends an unknown outcome through quiet hours', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/a');

  ctx.world.count = 1;
  ctx.world.quietEndMs = ctx.clock.now() + 3_600_000;

  ctx.write(ctx.unknownOutcome);

  await ctx.waitForSleep();

  ctx.clock.advance(ctx.batchMs);

  await waitFor(() => {
    expect(ctx.sent).toHaveLength(1);
  });

  expect(ctx.sent[0]?.notice.level).toBe('loud');
});

test('it sends the spending stop through quiet hours with the stop sentence', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/a');

  ctx.world.count = 0;
  ctx.world.isStopStanding = true;
  ctx.world.quietEndMs = ctx.clock.now() + 3_600_000;

  ctx.write({ kind: 'spend.stop_tripped', payload: {} });

  await ctx.waitForSleep();

  ctx.clock.advance(ctx.batchMs);

  await waitFor(() => {
    expect(ctx.sent).toHaveLength(1);
  });

  expect(ctx.sent[0]?.notice).toStrictEqual({
    level: 'loud',
    count: 0,
    sentence: 'stop',
    link: 'https://nixie.example.org/proposals',
  });
});

test('it replaces the notice on screen with a quiet one when an item goes away', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/a');

  ctx.world.count = 2;

  ctx.write(ctx.alwaysAsk);

  await ctx.waitForSleep();

  ctx.clock.advance(ctx.batchMs);

  await waitFor(() => {
    expect(ctx.sent).toHaveLength(1);
  });

  ctx.world.count = 1;

  ctx.write({ kind: 'proposals.settled', payload: {} });

  await ctx.waitForSleep();

  ctx.clock.advance(ctx.batchMs);

  await waitFor(() => {
    expect(ctx.sent).toHaveLength(2);
  });

  expect(ctx.sent[1]?.notice).toStrictEqual({
    level: 'quiet',
    count: 1,
    sentence: 'items',
    link: 'https://nixie.example.org/proposals',
  });
});

test('it removes a subscription that the push service answers gone', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/gone');
  await ctx.subscribe('https://push.example.test/kept');

  ctx.answerWith('https://push.example.test/gone', [{ status: 'gone' }]);

  ctx.world.count = 1;

  ctx.write(ctx.alwaysAsk);

  await ctx.waitForSleep();

  ctx.clock.advance(ctx.batchMs);

  await waitFor(async () => {
    const endpoints = await ctx.readEndpoints();

    expect(endpoints).toStrictEqual(['https://push.example.test/kept']);
  });
});

test('it keeps a subscription that registered again, with the same keys, while its old send was in flight', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/a-renewed');
  await ctx.subscribe('https://push.example.test/b-gone');

  ctx.answerWith('https://push.example.test/a-renewed', [{ status: 'gone' }]);
  ctx.answerWith('https://push.example.test/b-gone', [{ status: 'gone' }]);

  ctx.world.onSend = () => ctx.subscribe('https://push.example.test/a-renewed', 'session-b');
  ctx.world.count = 1;

  ctx.write(ctx.alwaysAsk);

  await ctx.waitForSleep();

  ctx.clock.advance(ctx.batchMs);

  await waitFor(async () => {
    const endpoints = await ctx.readEndpoints();

    expect(endpoints).toStrictEqual(['https://push.example.test/a-renewed']);
  });
});

test('it sends again after the wait that the push service names', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/a');

  ctx.answerWith('https://push.example.test/a', [{ status: 'retry', afterMs: 3000 }]);

  ctx.world.count = 1;

  ctx.write(ctx.alwaysAsk);

  await ctx.waitForSleep();

  ctx.clock.advance(ctx.batchMs);

  await ctx.waitForSleep();

  const afterFirstTry = ctx.sent.length;

  ctx.clock.advance(3000);

  await waitFor(() => {
    expect(ctx.sent).toHaveLength(2);
  });

  expect(afterFirstTry).toBe(1);
});

test('it sends an unknown outcome that arrives while the quiet hours are read', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/a');

  ctx.world.count = 1;
  ctx.world.quietEndMs = ctx.clock.now() + 3_600_000;

  ctx.world.onRead = async () => {
    ctx.write(ctx.unknownOutcome);

    // the first record and this one, so the notifier has taken both before the read ends
    await waitFor(() => {
      expect(ctx.readHandledCount()).toBe(2);
    });
  };

  ctx.write(ctx.alwaysAsk);

  await ctx.waitForSleep();

  ctx.clock.advance(ctx.batchMs);

  await waitFor(() => {
    expect(ctx.sent).toHaveLength(1);
  });

  expect(ctx.sent[0]?.notice.level).toBe('loud');
});

test('it starts a quiet notice for a proposal that still waits when a client stops showing nixie', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/a');

  ctx.world.count = 1;
  ctx.world.isPresent = true;

  ctx.write(ctx.memoryProposal);

  await ctx.waitForSleep();

  ctx.clock.advance(ctx.batchMs);

  await ctx.waitForSleep();

  const whilePresent = ctx.sent.length;

  ctx.world.isPresent = false;

  ctx.clock.advance(ctx.batchMs);

  await waitFor(() => {
    expect(ctx.sent).toHaveLength(1);
  });

  expect([whilePresent, ctx.sent[0]?.notice.level]).toStrictEqual([0, 'quiet']);
});

test('it sends no retry to a subscription that was revoked during the wait', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/revoked', 'session-b');
  await ctx.subscribe('https://push.example.test/kept');

  ctx.answerWith('https://push.example.test/revoked', [{ status: 'retry', afterMs: 3000 }]);
  ctx.answerWith('https://push.example.test/kept', [{ status: 'retry', afterMs: 3000 }]);

  ctx.world.count = 1;

  ctx.write(ctx.alwaysAsk);

  await ctx.waitForSleep();

  ctx.clock.advance(ctx.batchMs);

  await ctx.waitForSleep();
  await ctx.revoke('session-b');

  ctx.clock.advance(3000);

  await waitFor(() => {
    expect(ctx.sent.length).toBeGreaterThanOrEqual(3);
  });

  expect(ctx.sent.map((entry) => entry.endpoint).toSorted()).toStrictEqual([
    'https://push.example.test/kept',
    'https://push.example.test/kept',
    'https://push.example.test/revoked',
  ]);
});

test('it sends no notice while a call is live, then sends it when the call ends', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/a');

  ctx.world.count = 1;
  ctx.world.isCallLive = true;

  ctx.write(ctx.alwaysAsk);

  await ctx.waitForSleep();

  ctx.clock.advance(ctx.batchMs);

  await ctx.waitForSleep();

  const whileLive = ctx.sent.length;

  ctx.world.isCallLive = false;

  ctx.clock.advance(ctx.batchMs);

  await waitFor(() => {
    expect(ctx.sent).toHaveLength(1);
  });

  expect(whileLive).toBe(0);
});

test('it sends no notice when a call goes live after the notifier plans the send, then sends it when the call ends', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/a');

  ctx.world.count = 1;

  ctx.world.onRead = () => {
    ctx.world.isCallLive = true;

    return Promise.resolve();
  };

  ctx.write(ctx.alwaysAsk);

  await ctx.waitForSleep();

  ctx.clock.advance(ctx.batchMs);

  await ctx.waitForSleep();

  const whileLive = ctx.sent.length;

  ctx.world.isCallLive = false;

  ctx.clock.advance(ctx.batchMs);

  await waitFor(() => {
    expect(ctx.sent).toHaveLength(1);
  });

  expect(whileLive).toBe(0);
});

test('it sends no notice when a call goes live while the send reads what waits, then sends it when the call ends', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/a');

  ctx.world.count = 1;

  // the first read belongs to the plan, and the second to the send
  ctx.world.onReadState = (readNumber) => {
    if (readNumber === 2) {
      ctx.world.isCallLive = true;
    }
  };

  ctx.write(ctx.alwaysAsk);

  await ctx.waitForSleep();

  ctx.clock.advance(ctx.batchMs);

  await ctx.waitForSleep();

  const whileLive = ctx.sent.length;

  ctx.world.isCallLive = false;

  ctx.clock.advance(ctx.batchMs);

  await waitFor(() => {
    expect(ctx.sent).toHaveLength(1);
  });

  expect(whileLive).toBe(0);
});

test('it sends no retry when a call goes live during the wait', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/a');

  ctx.answerWith('https://push.example.test/a', [{ status: 'retry', afterMs: 3000 }]);

  ctx.world.count = 1;

  ctx.write(ctx.alwaysAsk);

  await ctx.waitForSleep();

  ctx.clock.advance(ctx.batchMs);

  await ctx.waitForSleep();

  ctx.world.isCallLive = true;

  ctx.clock.advance(3000);

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(0);
  });

  expect(ctx.sent).toHaveLength(1);
});

test('it counts again in a retry, so a proposal deferred during the wait is left out', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/a');

  ctx.answerWith('https://push.example.test/a', [{ status: 'retry', afterMs: 3000 }]);

  ctx.world.count = 2;

  ctx.write(ctx.alwaysAsk);

  await ctx.waitForSleep();

  ctx.clock.advance(ctx.batchMs);

  await ctx.waitForSleep();

  ctx.world.count = 1;

  ctx.clock.advance(3000);

  await waitFor(() => {
    expect(ctx.sent).toHaveLength(2);
  });

  expect(ctx.sent.map((entry) => entry.notice.count)).toStrictEqual([2, 1]);
});

test('it sends no loud retry once nothing waits any more', async () => {
  const ctx = await setupTest();

  await ctx.subscribe('https://push.example.test/a');

  ctx.answerWith('https://push.example.test/a', [{ status: 'retry', afterMs: 3000 }]);

  ctx.world.count = 1;

  ctx.write(ctx.alwaysAsk);

  await ctx.waitForSleep();

  ctx.clock.advance(ctx.batchMs);

  await ctx.waitForSleep();

  ctx.world.count = 0;

  ctx.clock.advance(3000);

  await waitFor(() => {
    expect(ctx.clock.countPending()).toBe(0);
  });

  expect(ctx.sent).toHaveLength(1);
});

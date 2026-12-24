import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import type { LockState } from '../lock/types.ts';
import { buildStubTimer } from '../test-utils/build-stub-timer.ts';
import type { ShownPage } from './create-show-sender.ts';
import { createShowSender } from './create-show-sender.ts';

function setupTest() {
  const timer = buildStubTimer();
  const sent: (ShownPage & { readonly atMs: number })[] = [];
  const answers: (() => Promise<unknown>)[] = [];
  const locks: { state: LockState } = { state: { kind: 'open', refusal: null } };

  const lockListeners = new Set<() => void>();

  const sender = createShowSender({
    show: (page, signal) => {
      sent.push({ ...page, atMs: timer.now() });

      const aborted = new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          reject(new Error('the page gave the request up'));
        });
      });

      return Promise.race([answers.shift()?.() ?? Promise.resolve({}), aborted]);
    },
    startTimer: timer.startTimer,
    lock: {
      readState: () => locks.state,
      subscribe: (onChange) => {
        lockListeners.add(onChange);

        return () => {
          lockListeners.delete(onChange);
        };
      },
    },
  });

  const stop = sender.start();

  onTestFinished(() => {
    sender.updateFeed(null);

    stop();
  });

  return {
    timer,
    sender,
    sent,

    // Has nixie answer the next call that has no answer yet as this says.
    answerNext: (answer: () => Promise<unknown>) => {
      answers.push(answer);
    },
    updateLock: (state: LockState) => {
      locks.state = state;

      for (const listener of lockListeners) {
        listener();
      }
    },

    // Resolves once that many calls went out and the last one's wait for the next has begun.
    waitForSent: async (count: number) => {
      await waitFor(() => {
        expect(sent).toHaveLength(count);
        expect(timer.countPending()).toBe(1);
      });

      // the wait of the call itself gives way to the wait for the next one
      await new Promise<void>((resolve) => {
        setImmediate(resolve);
      });
    },
  };
}

test('it says that the page is on screen as its feed opens, and every 60 seconds', async () => {
  const ctx = setupTest();

  ctx.sender.updateFeed('feed-1');

  await ctx.waitForSent(1);

  ctx.timer.advance(60_000);

  await ctx.waitForSent(2);

  ctx.timer.advance(60_000);

  await ctx.waitForSent(3);

  expect(ctx.sent).toStrictEqual([
    { feedID: 'feed-1', threadID: null, atMs: 0 },
    { feedID: 'feed-1', threadID: null, atMs: 60_000 },
    { feedID: 'feed-1', threadID: null, atMs: 120_000 },
  ]);
});

test('it says at once that the page shows another thread, or none', async () => {
  const ctx = setupTest();
  const leaveBeds = ctx.sender.addThread('beds');

  ctx.sender.updateFeed('feed-1');

  await ctx.waitForSent(1);

  // as a move between two pages does: the old one goes in the same moment that the new one comes
  leaveBeds();

  const leaveShed = ctx.sender.addThread('shed');

  await ctx.waitForSent(2);

  leaveShed();

  await ctx.waitForSent(3);

  expect(ctx.sent.map((page) => page.threadID)).toStrictEqual(['beds', 'shed', null]);
});

test('it holds a change of thread until nixie answered the call before it', async () => {
  const ctx = setupTest();
  const first = Promise.withResolvers<unknown>();

  ctx.answerNext(() => first.promise);
  ctx.sender.addThread('beds');
  ctx.sender.updateFeed('feed-1');
  ctx.sender.addThread('shed');

  await ctx.waitForSent(1);

  const whileWaiting = ctx.sent.length;

  first.resolve({});

  await ctx.waitForSent(2);

  expect({ whileWaiting, threads: ctx.sent.map((page) => page.threadID) }).toStrictEqual({
    whileWaiting: 1,
    threads: ['beds', 'shed'],
  });
});

test('it tries again with growing pauses after a failure, and every 60 seconds once nixie answers', async () => {
  const ctx = setupTest();

  ctx.answerNext(() => Promise.reject(new TypeError('Failed to fetch')));
  ctx.answerNext(() => Promise.reject(new TypeError('Failed to fetch')));
  ctx.sender.updateFeed('feed-1');

  await ctx.waitForSent(1);

  ctx.timer.advance(1000);

  await ctx.waitForSent(2);

  ctx.timer.advance(2000);

  await ctx.waitForSent(3);

  ctx.timer.advance(60_000);

  await ctx.waitForSent(4);

  expect(ctx.sent.map((page) => page.atMs)).toStrictEqual([0, 1000, 3000, 63_000]);
});

test('it gives up a call that nixie never answers after 10 seconds, and tries again', async () => {
  const ctx = setupTest();

  ctx.answerNext(() => new Promise(() => {}));
  ctx.sender.updateFeed('feed-1');

  await ctx.waitForSent(1);

  ctx.timer.advance(10_000);

  await ctx.waitForSent(1);

  ctx.timer.advance(1000);

  await ctx.waitForSent(2);

  expect(ctx.sent.map((page) => page.atMs)).toStrictEqual([0, 11_000]);
});

test('it says nothing without a feed, and names the new feed at once after a lost one', async () => {
  const ctx = setupTest();

  ctx.sender.updateFeed('feed-1');

  await ctx.waitForSent(1);

  ctx.sender.updateFeed(null);
  ctx.timer.advance(180_000);

  const whileLost = ctx.sent.length;

  ctx.sender.updateFeed('feed-2');

  await ctx.waitForSent(2);

  expect({ whileLost, feeds: ctx.sent.map((page) => page.feedID) }).toStrictEqual({
    whileLost: 1,
    feeds: ['feed-1', 'feed-2'],
  });
});

test.each<LockState>([{ kind: 'covered' }, { kind: 'locked', isOnItsWay: false }])(
  'it says nothing while the lock is $kind, and says so at once when it opens',
  async (covered) => {
    const ctx = setupTest();

    ctx.sender.updateFeed('feed-1');

    await ctx.waitForSent(1);

    ctx.updateLock(covered);
    ctx.timer.advance(180_000);
    ctx.sender.addThread('beds');

    const whileCovered = ctx.sent.length;

    ctx.updateLock({ kind: 'open', refusal: null });

    await ctx.waitForSent(2);

    expect({ whileCovered, last: ctx.sent.at(-1) }).toStrictEqual({
      whileCovered: 1,
      last: { feedID: 'feed-1', threadID: 'beds', atMs: 180_000 },
    });
  },
);

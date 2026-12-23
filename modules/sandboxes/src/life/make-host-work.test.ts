import { expect, test } from 'bun:test';
import { manualClock } from '@heynixie/kernel/test-utils';
import type { SandboxRuntime } from '@heynixie/sandbox';
import { createFakeRuntime } from '../test-utils/index.ts';
import { createHostState } from './create-host-state.ts';
import { makeHostWork } from './make-host-work.ts';

function setupTest() {
  const host = {
    connect: (): Promise<SandboxRuntime> => Promise.reject(new Error('the host is down')),
  };

  const late = { reason: 'the host was down at the start', connect: () => host.connect() };
  const state = createHostState(late);
  const waitedMs: number[] = [];

  // Every wait ends at once, and leaves its length.
  const clock = {
    now: () => 0,
    sleep: (durationMs: number) => {
      waitedMs.push(durationMs);

      return Promise.resolve();
    },
  };

  const planOf = (used: Parameters<typeof makeHostWork>[0]['clock']) =>
    makeHostWork({
      late,
      state,
      clock: used,
      onConnected: () => {},
    });

  const work = planOf(clock);

  const stop = new AbortController();

  return {
    host,
    state,
    waitedMs,
    stop,
    workOn: planOf,
    tryTimes: async (times: number) => {
      const statuses: string[] = [];

      for (let round = 0; round < times; round += 1) {
        const [settled] = await Promise.allSettled([
          work({ closing: stop.signal, signal: stop.signal }),
        ]);

        statuses.push(settled.status);
      }

      return statuses;
    },
  };
}

test("it waits 1, 2, 4, 8, 16 and then 30 s between tries, past the worker's own back-off of 1 s", async () => {
  const ctx = setupTest();

  const statuses = await ctx.tryTimes(8);

  expect({ statuses, waitedMs: ctx.waitedMs }).toStrictEqual({
    statuses: Array.from({ length: 8 }, () => 'rejected'),
    waitedMs: [1000, 3000, 7000, 15_000, 29_000, 29_000],
  });
});

test('it connects once the host answers, and from then only asks whether it still does', async () => {
  const ctx = setupTest();
  const asked: string[] = [];

  ctx.host.connect = () => {
    asked.push('connect');

    return Promise.resolve(createFakeRuntime().runtime);
  };

  const statuses = await ctx.tryTimes(2);

  expect({ statuses, asked, isReady: ctx.state.readHost().isReady }).toStrictEqual({
    statuses: ['fulfilled', 'fulfilled'],
    asked: ['connect'],
    isReady: true,
  });
});

test('it reports no failure when nixie stops during a try', async () => {
  const ctx = setupTest();
  const work = ctx.workOn(manualClock(0));

  ctx.host.connect = () => {
    ctx.stop.abort();

    return Promise.reject(new Error('the call was called off'));
  };

  const next = await work({ closing: ctx.stop.signal, signal: ctx.stop.signal });

  expect({ next, isReady: ctx.state.readHost().isReady }).toStrictEqual({
    next: { nextAtMs: null },
    isReady: false,
  });
});

test('it lets a try under way connect after nixie begins to stop', async () => {
  const ctx = setupTest();

  const closing = new AbortController();

  ctx.host.connect = () => {
    closing.abort();

    return Promise.resolve(createFakeRuntime().runtime);
  };

  const next = await ctx.workOn(manualClock(0))({
    closing: closing.signal,
    signal: ctx.stop.signal,
  });

  expect({ next, isReady: ctx.state.readHost().isReady }).toStrictEqual({
    next: { nextAtMs: 1000 },
    isReady: true,
  });
});

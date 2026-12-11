import { expect, test } from 'bun:test';
import { waitForCondition } from '@heynixie/testing';
import type { LoopHostFrame } from '@heynixie/wire/loop';
import { buildMockLoopAnswer } from '../test-utils/build-mock-loop-answer';
import { buildScriptedLoopGuest } from '../test-utils/build-scripted-loop-guest';
import { runLoopRequest } from './run-loop-request';
import type { LoopGuest } from './types';

function setupTest() {
  return {
    // a channel that never sends a frame
    buildSilentFrames: (): LoopGuest['frames'] => ({
      [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }),
    }),

    // a channel that sends these frames, then waits
    buildFrames: (frames: readonly unknown[]): LoopGuest['frames'] => ({
      [Symbol.asyncIterator]: () => {
        const queued = [...frames];

        return {
          next: () =>
            queued.length === 0
              ? new Promise(() => {})
              : Promise.resolve({ done: false, value: queued.shift() }),
        };
      },
    }),
    buildRequest: (): Extract<LoopHostFrame, { type: 'request' }> => ({
      type: 'request',
      request: 1,
      profile: {
        harness: 'loop',
        api: 'anthropic-messages',
        model: 'claude-test-1',
        baseURL: 'http://broker.test/anthropic',
        effort: 'medium',
        cacheLifetime: 'short',
        credential: { kind: 'api_key' },
      },
      input: { cacheKey: 'cache-1', system: 'You keep the garden log.', tools: [], messages: [] },
    }),
  };
}

test('it sends nothing and ends the request as aborted when the interrupt came before the send', async () => {
  const ctx = setupTest();
  const scripted = buildScriptedLoopGuest([]);

  const end = await runLoopRequest(scripted.guest, ctx.buildRequest(), {
    interrupt: AbortSignal.abort(),
    stop: new AbortController().signal,
    afterSend: () => Promise.resolve(),
    log: () => {},
  });

  expect({ end, sent: scripted.sent }).toStrictEqual({
    end: { kind: 'aborted', usage: null },
    sent: [],
  });
});

test('it ends the request as a guest failure when the guest refuses the request frame', async () => {
  const ctx = setupTest();

  const guest: LoopGuest = {
    send: () => Promise.reject(new Error('the channel closed')),
    frames: ctx.buildSilentFrames(),
    stop: () => Promise.resolve(),
  };

  const end = await runLoopRequest(guest, ctx.buildRequest(), {
    interrupt: new AbortController().signal,
    stop: new AbortController().signal,
    afterSend: () => Promise.resolve(),
    log: () => {},
  });

  expect(end).toStrictEqual({
    kind: 'guest_failed',
    detail: 'the guest closed its channel with no answer',
    usage: null,
  });
});

test('it ends the request as a guest failure when the channel breaks on a frame', async () => {
  const ctx = setupTest();

  const guest: LoopGuest = {
    send: () => Promise.resolve(),
    frames: {
      [Symbol.asyncIterator]: () => ({
        next: () => Promise.reject(new Error('the guest sent a frame that fails its schema')),
      }),
    },
    stop: () => Promise.resolve(),
  };

  const end = await runLoopRequest(guest, ctx.buildRequest(), {
    interrupt: new AbortController().signal,
    stop: new AbortController().signal,
    afterSend: () => Promise.resolve(),
    log: () => {},
  });

  expect(end).toStrictEqual({
    kind: 'guest_failed',
    detail: 'the guest sent a frame that fails its schema',
    usage: null,
  });
});

test('it ends the request as a guest failure when a frame for it fails the frame schema', async () => {
  const ctx = setupTest();

  const guest: LoopGuest = {
    send: () => Promise.resolve(),
    frames: ctx.buildFrames([{ request: 1, type: 'unexpected' }]),
    stop: () => Promise.resolve(),
  };

  const end = await runLoopRequest(guest, ctx.buildRequest(), {
    interrupt: new AbortController().signal,
    stop: new AbortController().signal,
    afterSend: () => Promise.resolve(),
    log: () => {},
  });

  expect(end).toStrictEqual({
    kind: 'guest_failed',
    detail: 'the guest sent a frame that fails its schema',
    usage: null,
  });
});

test('it ends the request as a guest failure when the guest reports an abort that nixie never sent', async () => {
  const ctx = setupTest();

  const usage = {
    uncachedInputTokens: 300,
    cacheReadTokens: 0,
    cacheWrite5mTokens: 0,
    cacheWrite1hTokens: 0,
    outputTokens: 0,
  };

  const guest: LoopGuest = {
    send: () => Promise.resolve(),
    frames: ctx.buildFrames([
      { request: 1, type: 'failed', error: 'aborted', detail: 'the request was aborted', usage },
    ]),
    stop: () => Promise.resolve(),
  };

  const end = await runLoopRequest(guest, ctx.buildRequest(), {
    interrupt: new AbortController().signal,
    stop: new AbortController().signal,
    afterSend: () => Promise.resolve(),
    log: () => {},
  });

  expect(end).toStrictEqual({
    kind: 'guest_failed',
    detail: 'the guest reported an abort that nixie did not ask for',
    usage,
  });
});

test('it stops the guest on a stop even when the abort frame never leaves', async () => {
  const ctx = setupTest();

  const stop = new AbortController();

  const stopped = { count: 0 };

  const guest: LoopGuest = {
    send: (frame) => (frame.type === 'abort' ? new Promise(() => {}) : Promise.resolve()),
    frames: ctx.buildSilentFrames(),
    stop: () => {
      stopped.count += 1;

      return Promise.resolve();
    },
  };

  const request = runLoopRequest(guest, ctx.buildRequest(), {
    interrupt: new AbortController().signal,
    stop: stop.signal,
    afterSend: () => {
      stop.abort();

      return Promise.resolve();
    },
    log: () => {},
  });

  const [settled] = await Promise.allSettled([request]);

  expect({ status: settled?.status, stops: stopped.count }).toStrictEqual({
    status: 'rejected',
    stops: 1,
  });
});

test('it stops the guest on a stop that comes while the request frame has not left', async () => {
  const ctx = setupTest();

  const stop = new AbortController();

  const requestSeen = Promise.withResolvers<void>();
  const stopped = { count: 0 };

  const guest: LoopGuest = {
    send: () => {
      requestSeen.resolve();

      return new Promise(() => {});
    },
    frames: ctx.buildSilentFrames(),
    stop: () => {
      stopped.count += 1;

      return Promise.resolve();
    },
  };

  const request = runLoopRequest(guest, ctx.buildRequest(), {
    interrupt: new AbortController().signal,
    stop: stop.signal,
    afterSend: () => Promise.resolve(),
    log: () => {},
  });

  const ending = Promise.allSettled([request]);

  await requestSeen.promise;

  stop.abort();

  await waitForCondition(() => stopped.count > 0, { timeoutMs: 1000 });

  const [settled] = await ending;

  expect({ status: settled?.status, stops: stopped.count }).toStrictEqual({
    status: 'rejected',
    stops: 1,
  });
});

test('it stops the guest and sends nothing when the stop came before the send', async () => {
  const ctx = setupTest();
  const sent: string[] = [];
  const stopped = { count: 0 };

  const guest: LoopGuest = {
    send: (frame) => {
      sent.push(frame.type);

      return Promise.resolve();
    },
    frames: ctx.buildSilentFrames(),
    stop: () => {
      stopped.count += 1;

      return Promise.resolve();
    },
  };

  const request = runLoopRequest(guest, ctx.buildRequest(), {
    interrupt: new AbortController().signal,
    stop: AbortSignal.abort(),
    afterSend: () => Promise.resolve(),
    log: () => {},
  });

  const [settled] = await Promise.allSettled([request]);

  expect({ status: settled?.status, sent, stops: stopped.count }).toStrictEqual({
    status: 'rejected',
    sent: [],
    stops: 1,
  });
});

test('it stops the guest on a stop that comes while the step waits after the send', async () => {
  const ctx = setupTest();

  const stop = new AbortController();

  const stopped = { count: 0 };

  const guest: LoopGuest = {
    send: () => Promise.resolve(),
    frames: ctx.buildSilentFrames(),
    stop: () => {
      stopped.count += 1;

      return Promise.resolve();
    },
  };

  const request = runLoopRequest(guest, ctx.buildRequest(), {
    interrupt: new AbortController().signal,
    stop: stop.signal,
    afterSend: () => {
      stop.abort();

      return new Promise(() => {});
    },
    log: () => {},
  });

  const [settled] = await Promise.allSettled([request]);

  expect({ status: settled?.status, stops: stopped.count }).toStrictEqual({
    status: 'rejected',
    stops: 1,
  });
});

test('it takes the usage of the frame that ends an interrupted request though the abort frame never leaves', async () => {
  const ctx = setupTest();

  const interrupt = new AbortController();

  const answer = buildMockLoopAnswer('Bed 3 holds kale.');
  const abortSeen = Promise.withResolvers<void>();

  const guest: LoopGuest = {
    send: (frame) => {
      if (frame.type === 'abort') {
        abortSeen.resolve();

        return new Promise(() => {});
      }

      return Promise.resolve();
    },
    frames: {
      [Symbol.asyncIterator]: () => ({
        next: async () => {
          await abortSeen.promise;

          return { done: false, value: { request: 1, ...answer } };
        },
      }),
    },
    stop: () => Promise.resolve(),
  };

  const end = await runLoopRequest(guest, ctx.buildRequest(), {
    interrupt: interrupt.signal,
    stop: new AbortController().signal,
    afterSend: () => {
      interrupt.abort();

      return Promise.resolve();
    },
    log: () => {},
  });

  expect(end).toStrictEqual({
    kind: 'aborted',
    usage: {
      uncachedInputTokens: 300,
      cacheReadTokens: 0,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: 20,
    },
  });
});

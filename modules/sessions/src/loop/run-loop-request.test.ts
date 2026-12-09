import { expect, test } from 'bun:test';
import type { LoopHostFrame } from '@heynixie/wire/loop';
import { buildScriptedLoopGuest } from '../test-utils/build-scripted-loop-guest';
import { runLoopRequest } from './run-loop-request';
import type { LoopGuest } from './types';

function setupTest() {
  return {
    // a channel that never sends a frame
    buildSilentFrames: (): LoopGuest['frames'] => ({
      [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }),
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

test('it ends the request as closed when the guest refuses the request frame', async () => {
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

  expect(end).toStrictEqual({ kind: 'closed' });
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

  await expect(request).rejects.toThrow();

  expect(stopped.count).toBe(1);
});

import { expect, test } from 'bun:test';
import type { WaysOut } from '@heynixie/network';
import { buildStoppableWaysOut } from './build-stoppable-ways-out.ts';

// Ways out whose requests and sockets wait until their signal ends them, as one to a site that
// never answers does.
function setupTest() {
  const given: WaysOut = {
    fetch: (_url, init) =>
      new Promise<never>((_resolve, reject) => {
        const signal = init?.signal ?? new AbortController().signal;

        signal.addEventListener('abort', () => {
          const reason = signal.reason instanceof Error ? signal.reason : new Error('ended');

          reject(reason);
        });

        signal.throwIfAborted();
      }),
    connect: (_url, request) =>
      new Promise<never>((_resolve, reject) => {
        request.signal.addEventListener('abort', () => {
          const reason =
            request.signal.reason instanceof Error ? request.signal.reason : new Error('ended');

          reject(reason);
        });

        request.signal.throwIfAborted();
      }),
  };

  return buildStoppableWaysOut(given);
}

test('it ends a request still waiting for its answer when it stops', async () => {
  const ctx = setupTest();
  const sent = ctx.waysOut.fetch('https://shed.test/shed');

  ctx.stop();

  await expect(sent).rejects.toThrow('nixie stopped, so the request ended');
});

test('it ends a socket still opening when it stops', async () => {
  const ctx = setupTest();

  const opening = ctx.waysOut.connect('wss://shed.test/talk', {
    headers: new Headers(),
    signal: new AbortController().signal,
  });

  ctx.stop();

  await expect(opening).rejects.toThrow('nixie stopped, so the request ended');
});

test('it refuses a request sent after it stopped', async () => {
  const ctx = setupTest();

  ctx.stop();

  await expect(ctx.waysOut.fetch('https://shed.test/shed')).rejects.toThrow(
    'nixie stopped, so the request ended',
  );
});

test("it keeps the request's own signal, so the caller can still end it", async () => {
  const ctx = setupTest();

  const caller = new AbortController();

  const sent = ctx.waysOut.fetch('https://shed.test/shed', { signal: caller.signal });

  caller.abort(new Error('the caller gave up'));

  await expect(sent).rejects.toThrow('the caller gave up');
});

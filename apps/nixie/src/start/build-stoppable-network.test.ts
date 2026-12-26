import { expect, test } from 'bun:test';
import { createNetworkPass } from '@heynixie/kernel/test-utils';
import type { Network } from '@heynixie/network';
import { buildStoppableNetwork } from './build-stoppable-network.ts';

// A network whose requests and sockets wait until their signal ends them, as one to a site that
// never answers does.
function setupTest() {
  const given: Network = {
    localOrigins: new Set(),
    fetch: (_pass, _url, init) =>
      new Promise<never>((_resolve, reject) => {
        const signal = init?.signal ?? new AbortController().signal;

        signal.addEventListener('abort', () => {
          const reason = signal.reason instanceof Error ? signal.reason : new Error('ended');

          reject(reason);
        });

        signal.throwIfAborted();
      }),
    connect: (_pass, _url, init) =>
      new Promise<never>((_resolve, reject) => {
        const signal = init?.signal ?? new AbortController().signal;

        signal.addEventListener('abort', () => {
          const reason = signal.reason instanceof Error ? signal.reason : new Error('ended');

          reject(reason);
        });

        signal.throwIfAborted();
      }),
  };

  const pass = createNetworkPass([], new AbortController().signal).pass;

  return { ...buildStoppableNetwork(given), pass };
}

test('it ends a request still waiting for its answer when it stops', async () => {
  const ctx = setupTest();
  const sent = ctx.network.fetch(ctx.pass, 'https://shed.test/shed');

  ctx.stop();

  await expect(sent).rejects.toThrow('nixie stopped, so the request ended');
});

test('it ends a socket still opening when it stops', async () => {
  const ctx = setupTest();
  const opening = ctx.network.connect(ctx.pass, 'wss://shed.test/talk');

  ctx.stop();

  await expect(opening).rejects.toThrow('nixie stopped, so the request ended');
});

test('it refuses a request sent after it stopped', async () => {
  const ctx = setupTest();

  ctx.stop();

  await expect(ctx.network.fetch(ctx.pass, 'https://shed.test/shed')).rejects.toThrow(
    'nixie stopped, so the request ended',
  );
});

test("it keeps the request's own signal, so the caller can still end it", async () => {
  const ctx = setupTest();

  const caller = new AbortController();

  const sent = ctx.network.fetch(ctx.pass, 'https://shed.test/shed', { signal: caller.signal });

  caller.abort(new Error('the caller gave up'));

  await expect(sent).rejects.toThrow('the caller gave up');
});

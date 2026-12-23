import { expect, test } from 'bun:test';
import { manualClock } from '../test-utils/manual-clock.ts';
import { waitForQuiet } from '../test-utils/wait-for-quiet.ts';
import { watchSocket } from './watch-socket.ts';

// A socket that says one thing and then waits, whose reader can stop with the socket still open.
async function setupTest(readRefusal: () => Promise<Error | null>) {
  const clock = manualClock(0);
  const cuts: AbortSignal[] = [];

  const socket = await watchSocket(clock, {
    open: (signal) => {
      cuts.push(signal);

      return Promise.resolve({
        send: () => {},
        messages: new ReadableStream<string>({
          start: (controller) => {
            controller.enqueue('hello');
          },
        }),
        close: () => {},
        [Symbol.asyncDispose]: () => Promise.resolve(),
      });
    },
    signal: null,
    ended: new AbortController().signal,
    readRefusal,
  });

  return {
    socket,
    readIsCut: () => cuts.map((signal) => signal.aborted),
    advanceMinute: async () => {
      clock.advance(60_000);

      await waitForQuiet();
    },
  };
}

test('it closes the socket when nobody can say that it may stay open', async () => {
  const ctx = await setupTest(() => Promise.reject(new Error('the store took no write')));

  await ctx.advanceMinute();

  expect(ctx.readIsCut()).toStrictEqual([true]);
});

test('it goes on asking about a socket whose reader stopped early', async () => {
  const ctx = await setupTest(() => Promise.resolve(new Error('the rules deny it')));

  await ctx.socket.messages[Symbol.asyncIterator]().next();
  await ctx.socket.messages[Symbol.asyncIterator]().return?.();
  await ctx.advanceMinute();

  expect(ctx.readIsCut()).toStrictEqual([true]);
});

test('it asks no more once the caller closes the socket', async () => {
  const asked: number[] = [];

  const ctx = await setupTest(() => {
    asked.push(1);

    return Promise.resolve(null);
  });

  ctx.socket.close();

  await ctx.advanceMinute();

  expect(asked).toBeEmpty();
});

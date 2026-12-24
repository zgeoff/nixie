import { expect, test } from 'bun:test';
import { runLoop } from './run-loop.ts';

function setupTest() {
  const seen: string[] = [];

  const stop = new AbortController();

  return {
    seen,
    stop,
    loop: (runPass: (pass: number) => void) => {
      let passes = 0;

      return runLoop({
        runPass: () => {
          passes += 1;

          seen.push(`pass ${String(passes)}`);

          runPass(passes);

          return Promise.resolve();
        },
        onError: (error) => {
          seen.push(String(error));
        },
        sleep: (delayMs) => {
          seen.push(`waits ${String(delayMs)}`);

          return Promise.resolve();
        },
        pollMs: 5000,
        signal: stop.signal,
      });
    },
  };
}

test('it waits between two passes, and goes on after one that fails', async () => {
  const ctx = setupTest();

  await ctx.loop((pass) => {
    if (pass === 1) {
      throw new Error('the shed is locked');
    }

    ctx.stop.abort();
  });

  expect(ctx.seen).toStrictEqual([
    'pass 1',
    'Error: the shed is locked',
    'waits 5000',
    'pass 2',
    'waits 5000',
  ]);
});

test('it makes no pass once it was told to stop', async () => {
  const ctx = setupTest();

  ctx.stop.abort();

  await ctx.loop(() => {});

  expect(ctx.seen).toStrictEqual([]);
});

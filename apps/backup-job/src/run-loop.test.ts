import { expect, test } from 'bun:test';
import { runLoop } from './run-loop.ts';

function setupTest() {
  const stopping = new AbortController();

  const waits: number[] = [];
  const logged: string[] = [];

  return {
    stopping,
    waits,
    logged,
    options: {
      everyMs: 60_000,
      stop: stopping.signal,
      clock: {
        sleep: (delayMs: number) => {
          waits.push(delayMs);

          return Promise.resolve();
        },
      },
      log: (event: string) => {
        logged.push(event);
      },
    },
  };
}

test('it makes another pass after one that failed, until it is told to stop', async () => {
  const ctx = setupTest();
  const passes = { count: 0 };

  await runLoop(() => {
    passes.count += 1;

    if (passes.count === 1) {
      throw new Error('storage is down');
    }

    if (passes.count === 3) {
      ctx.stopping.abort();
    }

    return Promise.resolve();
  }, ctx.options);

  expect({ passes: passes.count, waits: ctx.waits, logged: ctx.logged }).toStrictEqual({
    passes: 3,
    waits: [60_000, 60_000, 60_000],
    logged: ['backup.loop_started', 'backup.failed'],
  });
});

test('it ends the pass under way before it stops', async () => {
  const ctx = setupTest();
  const gate = Promise.withResolvers<void>();
  const seen = { hasEnded: false };

  const looping = runLoop(async () => {
    await gate.promise;

    seen.hasEnded = true;
  }, ctx.options);

  ctx.stopping.abort();
  gate.resolve();

  await looping;

  expect(seen.hasEnded).toBeTrue();
});

import { expect, test } from 'bun:test';
import { superviseNixie } from './supervise-nixie.ts';

function setupTest(restarts: readonly (() => Promise<void>)[]) {
  const stopped = new AbortController();

  const changes: boolean[] = [];
  const failures: Error[] = [];
  let started = 0;

  return {
    stopped,
    changes,
    failures,
    supervise: () =>
      superviseNixie({
        stopped: stopped.signal,
        waitForExit: () => {
          // nixie exits for the last time when the harness stops
          if (started === restarts.length) {
            stopped.abort();
          }

          return Promise.resolve();
        },
        restart: () => {
          const restart = restarts[started];

          started += 1;

          return restart?.() ?? Promise.reject(new Error('the test planned no such start'));
        },
        onRunningChange: (isRunning) => {
          changes.push(isRunning);
        },
        onRestartFailed: (error) => {
          failures.push(error);
        },
      }),
  };
}

test('it starts nixie again after each exit until the harness stops', async () => {
  const ctx = setupTest([() => Promise.resolve(), () => Promise.resolve()]);

  await ctx.supervise();

  expect([ctx.changes, ctx.failures]).toStrictEqual([[false, true, false, true, false], []]);
});

test('it reports a nixie that does not start again, with the reason', async () => {
  const cause = new Error('the config names no model');

  const ctx = setupTest([() => Promise.reject(cause)]);

  await ctx.supervise();

  expect(ctx.changes).toStrictEqual([false]);
  expect(ctx.failures.map((error) => error.cause)).toStrictEqual([cause]);
});

test('it reports nothing when the harness stops while nixie starts again', async () => {
  const ctx = setupTest([
    () => {
      ctx.stopped.abort();

      return Promise.reject(new Error('nixie ended during its start'));
    },
  ]);

  await ctx.supervise();

  expect(ctx.failures).toStrictEqual([]);
});

import { expect, test } from 'bun:test';
import { createReadBatcher } from './create-read-batcher.ts';

function setupTest(isBusy: (operation: string) => boolean) {
  const timers: (() => void)[] = [];
  const reads: string[] = [];

  const batcher = createReadBatcher({
    startTimer: (run) => {
      timers.push(run);

      return () => {
        timers.splice(timers.indexOf(run), 1);
      };
    },
    delayMs: 1000,
    read: (operation) => {
      reads.push(operation);

      return !isBusy(operation);
    },
  });

  return {
    batcher,
    reads,
    timers,
    fireTimers: () => {
      for (const run of timers.splice(0)) {
        run();
      }
    },
  };
}

test('it reads an operation once for a burst of events within one delay', () => {
  const ctx = setupTest(() => false);

  ctx.batcher.schedule('kernel.activity');
  ctx.batcher.schedule('kernel.activity');
  ctx.batcher.schedule('kernel.activity');
  ctx.fireTimers();

  expect(ctx.reads).toStrictEqual(['kernel.activity']);
});

test('it reads nothing before the delay ends', () => {
  const ctx = setupTest(() => false);

  ctx.batcher.schedule('kernel.activity');

  expect({ reads: ctx.reads, timers: ctx.timers.length }).toStrictEqual({ reads: [], timers: 1 });
});

test('it tries a busy read again after the next delay', () => {
  const busy = new Set(['kernel.activity']);

  const ctx = setupTest((operation) => busy.has(operation));

  ctx.batcher.schedule('kernel.activity');
  ctx.fireTimers();
  busy.clear();
  ctx.fireTimers();

  expect(ctx.reads).toStrictEqual(['kernel.activity', 'kernel.activity']);
});

test('it reads nothing after it stops', () => {
  const ctx = setupTest(() => false);

  ctx.batcher.schedule('kernel.activity');
  ctx.batcher.stop();

  expect({ reads: ctx.reads, timers: ctx.timers.length }).toStrictEqual({ reads: [], timers: 0 });
});

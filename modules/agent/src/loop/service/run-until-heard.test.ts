import { expect, test } from 'bun:test';
import type { ThreadRoundEnd } from '../turn/run-thread-work.ts';
import { runUntilHeard } from './run-until-heard.ts';

test('it runs the work once more when an interrupt is recorded as the work ends', async () => {
  const interrupt = new AbortController();

  const ends: ThreadRoundEnd[] = [
    { nextAtMs: 30_000, hasMoved: true },
    { nextAtMs: 0, hasMoved: true },
  ];

  const ended = await runUntilHeard({
    interrupted: interrupt.signal,
    runWork: () => {
      interrupt.abort();

      return Promise.resolve(ends.shift() ?? { nextAtMs: null, hasMoved: false });
    },
    writeHeard: () => Promise.resolve(true),
  });

  expect(ended).toStrictEqual({ nextAtMs: 0, hasMoved: true });
});

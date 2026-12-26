import { expect, test } from 'bun:test';
import type { ThreadWorkEnd } from '../turn/run-thread-work.ts';
import { runUntilHeard } from './run-until-heard.ts';

test('it runs the work once more when an interrupt is recorded as the work ends', async () => {
  const interrupt = new AbortController();

  const ends: ThreadWorkEnd[] = [
    { nextAtMs: 30_000, isTurnOpen: true, isTurnFull: false },
    { nextAtMs: 0, isTurnOpen: true, isTurnFull: false },
  ];

  const ended = await runUntilHeard({
    interrupted: interrupt.signal,
    runWork: () => {
      interrupt.abort();

      return Promise.resolve(
        ends.shift() ?? { nextAtMs: null, isTurnOpen: false, isTurnFull: false },
      );
    },
    writeHeard: () => Promise.resolve(true),
  });

  expect(ended).toStrictEqual({ nextAtMs: 0, isTurnOpen: true, isTurnFull: false });
});

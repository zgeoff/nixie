import type { Clock } from '@heynixie/kernel';
import { ignoreRejection } from '@zgeoff/std';

interface TimeLimit extends Disposable {
  readonly signal: AbortSignal;
}

// Aborts its signal once the time is up, on nixie's own clock.
export function startTimeLimit(sleep: Clock['sleep'], limitMs: number): TimeLimit {
  const limit = new AbortController();
  const stop = new AbortController();

  const run = async (): Promise<void> => {
    await sleep(limitMs, stop.signal);

    // The wait also ends once nobody needs the limit.
    if (!stop.signal.aborted) {
      limit.abort(new Error('the time limit is up'));
    }
  };

  ignoreRejection(run(), 'the limit was no longer needed');

  return {
    signal: limit.signal,
    [Symbol.dispose]: () => {
      stop.abort();
    },
  };
}

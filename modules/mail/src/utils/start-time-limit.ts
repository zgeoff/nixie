import type { Clock } from '@heynixie/kernel';

export interface TimeLimit extends Disposable {
  // Aborts at the limit, or when the given signal does.
  readonly signal: AbortSignal;

  // whether the limit was reached
  readonly hasPassed: () => boolean;
}

// A limit on the clock that the feature was given. Dispose it once the work ends.
export function startTimeLimit(
  clock: Pick<Clock, 'sleep'>,
  limitMs: number,
  signal: AbortSignal,
): TimeLimit {
  const passed = new AbortController();
  const ended = new AbortController();

  const watch = async (): Promise<void> => {
    await clock.sleep(limitMs, ended.signal);

    if (!ended.signal.aborted) {
      passed.abort(new Error('the time limit passed'));
    }
  };

  void watch();

  return {
    signal: AbortSignal.any([signal, passed.signal]),
    hasPassed: () => passed.signal.aborted,
    [Symbol.dispose]: () => {
      ended.abort();
    },
  };
}

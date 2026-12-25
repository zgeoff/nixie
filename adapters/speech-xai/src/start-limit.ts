import type { Clock } from '@heynixie/kernel';

interface LimitOptions {
  readonly limitMs: number;
  readonly over: AbortSignal;
}

export interface Limit {
  readonly stop: () => void;
}

// Runs the work once the time has passed, unless it is stopped or the session ends first.
export function startLimit(
  clock: Pick<Clock, 'sleep'>,
  options: LimitOptions,
  work: () => void,
): Limit {
  const stopped = new AbortController();

  const ended = AbortSignal.any([stopped.signal, options.over]);

  const wait = async (): Promise<void> => {
    await clock.sleep(options.limitMs, ended);

    if (!ended.aborted) {
      work();
    }
  };

  void wait();

  return {
    stop: () => {
      stopped.abort();
    },
  };
}

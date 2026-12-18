import type { Clock } from '@heynixie/kernel';

export interface WaitLimit {
  readonly clock: Clock;
  readonly limitMs: number;
  readonly signal?: AbortSignal | undefined;
}

// Waits for the work, its time limit or the signal, whichever is first. The work goes on after a
// wait that gave up.
export async function waitWithin<T>(work: Promise<T>, limit: WaitLimit): Promise<T> {
  const ended = new AbortController();

  const cut = Promise.withResolvers<never>();

  const onAbort = () => {
    cut.reject(new Error('the wait for a sandbox was called off'));
  };

  limit.signal?.addEventListener('abort', onAbort, { once: true });

  if (limit.signal?.aborted === true) {
    onAbort();
  }

  void cutWhenLate(limit, ended.signal, cut.reject);

  try {
    return await Promise.race([work, cut.promise]);
  } finally {
    ended.abort();
    limit.signal?.removeEventListener('abort', onAbort);
  }
}

async function cutWhenLate(
  limit: WaitLimit,
  ended: AbortSignal,
  cut: (reason: Error) => void,
): Promise<void> {
  await limit.clock.sleep(limit.limitMs, ended);

  if (!ended.aborted) {
    cut(new Error('the sandbox runtime did not answer in time'));
  }
}

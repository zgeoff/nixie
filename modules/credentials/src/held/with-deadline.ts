import type { Clock } from '@heynixie/clock';

// Runs the work with a signal that aborts once the clock passes the deadline. The wait ends with
// the work, so a request that answered leaves no timer behind.
export async function withDeadline<T>(
  clock: Pick<Clock, 'sleep'>,
  timeoutMs: number,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const deadline = new AbortController();
  const settled = new AbortController();

  void (async () => {
    await clock.sleep(timeoutMs, settled.signal);

    // a sleep that the work's own end cancels resolves too, and that is no timeout
    if (!settled.signal.aborted) {
      deadline.abort();
    }
  })();

  try {
    return await work(deadline.signal);
  } finally {
    settled.abort();
  }
}

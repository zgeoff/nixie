import type { StartTimer } from '../utils/start-platform-timer.ts';

// Waits until the delay is over or the signal aborts, which stops the timer.
export async function waitForDelay(
  milliseconds: number,
  startTimer: StartTimer,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) {
    return;
  }

  const waited = Promise.withResolvers<void>();

  const stop = startTimer(() => {
    signal.removeEventListener('abort', cancel);
    waited.resolve();
  }, milliseconds);

  const cancel = (): void => {
    stop();

    waited.resolve();
  };

  signal.addEventListener('abort', cancel, { once: true });

  await waited.promise;
}

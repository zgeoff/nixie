import type { Clock } from '@zgeoff/std';

interface LoopOptions {
  readonly runPass: () => Promise<unknown>;
  readonly onError: (error: unknown) => void;
  readonly sleep: Clock['sleep'];
  readonly pollMs: number;
  readonly signal: AbortSignal;
}

// Makes a pass, waits, and makes the next, until the signal aborts. A pass under way always ends
// first, and one that fails leaves the next to try again.
export async function runLoop(options: LoopOptions): Promise<void> {
  while (!options.signal.aborted) {
    try {
      await options.runPass();
    } catch (error) {
      options.onError(error);
    }

    await options.sleep(options.pollMs, options.signal);
  }
}

import { writeFile } from 'node:fs/promises';
import type { Clock } from '@heynixie/kernel';

export interface HeartbeatOptions {
  readonly path: string;
  readonly clock: Clock;
  readonly onError: (error: unknown) => void;
}

// How far off the last time nixie was alive may read.
const EVERY_MS = 30_000;

// Writes the time to a file now and every 30 seconds after, so the next start can tell how long nixie
// was off. The returned stop ends it once its last write is over.
export function startHeartbeat(options: HeartbeatOptions): () => Promise<void> {
  const stopping = new AbortController();

  const signal = stopping.signal;

  const runUntilStopped = async () => {
    while (!signal.aborted) {
      try {
        await writeFile(options.path, String(options.clock.now()));
      } catch (error) {
        options.onError(error);
      }

      await options.clock.sleep(EVERY_MS, signal);
    }
  };

  const running = runUntilStopped();

  return () => {
    stopping.abort();

    return running;
  };
}

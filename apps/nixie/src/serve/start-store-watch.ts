import type { Clock, HealthPort } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';

export interface StoreWatchOptions {
  // Opens the store, and throws when it can't be read.
  readonly readHeadSeq: () => Promise<number>;
  readonly clock: Clock;
}

export interface StoreWatch {
  readonly health: HealthPort;
  readonly stop: () => void;
}

const EVERY_MS = 5000;

// A store read that takes longer than this answers unready, as v1's health check did.
const TIMEOUT_MS = 2000;

// Reads the store now and every 5 seconds after, and keeps the outcome in memory. Resolves once the
// first read has ended or run out of time.
export async function startStoreWatch(options: StoreWatchOptions): Promise<StoreWatch> {
  const clock = options.clock;

  const stopping = new AbortController();

  const state: { status: 'ready' | 'unready' } = { status: 'unready' };

  // Returns the read, which a slow store ends later than the check.
  const check = async () => {
    const timer = new AbortController();

    const reading = toSettledResult(options.readHeadSeq());

    const read = await Promise.race([
      reading,
      clock.sleep(TIMEOUT_MS, timer.signal).then(() => null),
    ]);

    timer.abort();

    state.status = read?.status === 'fulfilled' ? 'ready' : 'unready';

    return { reading };
  };

  const first = await check();

  const watch = async () => {
    let last = first;

    while (!stopping.signal.aborted) {
      await last.reading;

      await clock.sleep(EVERY_MS, stopping.signal);

      if (!stopping.signal.aborted) {
        last = await check();
      }
    }
  };

  void watch();

  return {
    health: { readStatus: () => state.status },
    stop: () => {
      stopping.abort();
    },
  };
}

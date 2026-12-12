import type { Clock, Sweep } from '@heynixie/clock';
import { startSweep } from '@heynixie/clock';
import type { MemoryStore } from '../types';

export interface LapseSweepOptions {
  readonly store: Pick<MemoryStore, 'lapse'>;
  readonly clock: Clock;
  readonly intervalMs?: number;
  readonly onError: (error: unknown) => void;
}

export type LapseSweep = Sweep;

const lapseSweepMs = 60 * 60 * 1000;

// Retires each item whose end time passed.
export function startLapseSweep(options: LapseSweepOptions): LapseSweep {
  return startSweep({
    clock: options.clock,
    intervalMs: options.intervalMs ?? lapseSweepMs,
    run: async () => {
      await options.store.lapse();
    },
    onError: options.onError,
  });
}

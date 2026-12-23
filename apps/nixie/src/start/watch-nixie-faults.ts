import { watchProcessFaults } from '@heynixie/logger';
import type { FaultWatchOptions } from '@heynixie/logger';
import { systemClock } from '@zgeoff/std';

// Logs what nothing in nixie's process caught, from before the command reads its settings.
export function watchNixieFaults(options: Omit<FaultWatchOptions, 'clock'>): void {
  watchProcessFaults({ ...options, clock: systemClock });
}

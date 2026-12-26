import type { WorkerLoop } from '../start-worker-loops.ts';
import type { Scrubber } from './create-scrubber.ts';

const SCRUB_RETRY_EVERY_MS = 1000;

// Retries a scrub a reader blocked, so erased bytes leave the file with no further call or stop.
export function buildScrubLoop(scrubber: Scrubber): WorkerLoop {
  return {
    name: 'kernel.scrub',
    everyMs: SCRUB_RETRY_EVERY_MS,
    work: () => scrubber.retryPending(),
  };
}

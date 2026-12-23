import type { Clock } from '@heynixie/clock';

// how long a stop waits for a new disk to take its copy state, without which a later move would
// read the empty disk as a source
const markingWaitMs = 5000;

export async function waitForMarking(marking: Promise<void>, clock: Clock): Promise<void> {
  const waited = new AbortController();

  await Promise.race([marking, clock.sleep(markingWaitMs, waited.signal)]);

  waited.abort();
}

import type { Outage } from '@heynixie/agent';
import { readOptionalText, toSettledResult } from '@zgeoff/std';
import { pickOutage } from './pick-outage.ts';

// The time nixie was off until now, from the file its last run kept writing, or null when it was not
// off for long or never ran. A file that can't be read holds up no start: the heartbeat that writes it
// next fails the same way, and says so.
export async function readOutage(path: string, nowMs: number): Promise<Outage | null> {
  const read = await toSettledResult(readOptionalText(path));

  return read.status === 'fulfilled' ? pickOutage(read.value, nowMs) : null;
}

import type { Outage } from '@heynixie/agent';
import { readOptionalText } from '@zgeoff/std';
import { pickOutage } from './pick-outage.ts';

// The time nixie was off until now, from the file its last run kept writing, or null when it was not
// off for long or never ran.
export async function readOutage(path: string, nowMs: number): Promise<Outage | null> {
  const text = await readOptionalText(path);

  return pickOutage(text, nowMs);
}

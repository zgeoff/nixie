import type { Outage } from '@heynixie/agent';
import { readOptionalText, toSettledResult } from '@zgeoff/std';
import { pickOutage } from './pick-outage.ts';
import { toAlivePath } from './to-alive-path.ts';

// The time nixie was off until now, from the file its last start kept writing beside the store, or
// null when it was off for noticeMs or less, or never ran. A file that can't be read holds up no
// start: the heartbeat that writes it next fails the same way, and says so.
export async function readOutage(
  dataPath: string,
  nowMs: number,
  noticeMs: number,
): Promise<Outage | null> {
  const read = await toSettledResult(readOptionalText(toAlivePath(dataPath)));

  return read.status === 'fulfilled' ? pickOutage(read.value, nowMs, noticeMs) : null;
}

import type { QuietHours } from '@heynixie/proposals';
import { pickReturnAt } from '@heynixie/proposals';

export interface QuietHoursSource {
  // the config's quiet hours, or undefined when it sets none
  readonly quietHours: QuietHours | undefined;

  // the user's time zone
  readonly readZone: () => Promise<string>;
}

// The end of the quiet hours that the time falls in, in the user's time zone, or null outside them.
export async function readQuietEndMs(
  source: QuietHoursSource,
  nowMs: number,
): Promise<number | null> {
  if (source.quietHours === undefined) {
    return null;
  }

  const zone = await source.readZone();

  const endMs = pickReturnAt(nowMs, source.quietHours, zone);

  return endMs > nowMs ? endMs : null;
}

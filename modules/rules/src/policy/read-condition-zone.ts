import type { WiredRead } from '@heynixie/kernel';

// null when the zone can't be read, so a condition that reads your local time counts as failed and
// every other rule still decides.
export async function readConditionZone(
  readZone: (wired: WiredRead) => Promise<string>,
  wired: WiredRead,
): Promise<string | null> {
  try {
    return await readZone(wired);
  } catch {
    return null;
  }
}

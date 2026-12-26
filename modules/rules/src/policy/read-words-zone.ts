import type { WiredRead } from '@heynixie/kernel';
import { readConditionZone } from './read-condition-zone.ts';

// The zone that words show a time in: yours, or UTC when yours can't be read. Each time in them
// shows its offset, so it stays true in either.
export async function readWordsZone(
  readZone: (wired: WiredRead) => Promise<string>,
  wired: WiredRead,
): Promise<string> {
  const zone = await readConditionZone(readZone, wired);

  return zone ?? 'UTC';
}

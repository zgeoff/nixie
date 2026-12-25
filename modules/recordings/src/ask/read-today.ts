import type { WiredRead } from '@heynixie/kernel';
import type { ReadZone } from '../types.ts';

interface TodayTx {
  readonly wired: WiredRead;
  readonly nowMs: number;
}

// Today's date where the user is, such as 2026-11-04. With no zone that can be read it is the date in
// UTC, so a fault never hides why a question was refused.
export async function readToday(tx: TodayTx, readZone: ReadZone): Promise<string> {
  try {
    const zone = await readZone(tx.wired);

    return formatISODate(tx.nowMs, zone);
  } catch {
    return formatISODate(tx.nowMs, 'UTC');
  }
}

// Sweden writes a date as ISO 8601 does.
function formatISODate(atMs: number, timeZone: string): string {
  return new Date(atMs).toLocaleDateString('sv-SE', { timeZone });
}

import type { ReadTx } from '@heynixie/kernel';
import type { ScriptEnd, ScriptsScope } from '../types.ts';

// How a script ends that nixie was restored since: the copy may lack what the script did after it was
// taken, so to go on could do it twice. Null for a script that no restore cut. The two times come from
// the clocks of two hosts, so a script counts as cut when it is the older by either.
export async function readRestoredEnd(
  tx: ReadTx<ScriptsScope>,
  startedAtMs: number,
): Promise<ScriptEnd | null> {
  const holds = await tx.readHolds();
  const pastHolds = await tx.readPastHolds([], 0);

  const restoredAtMs = [
    ...holds.flatMap((hold) =>
      hold.reason.kind === 'restored' ? [hold.sinceMs, hold.reason.takenAtMs] : [],
    ),
    ...pastHolds.flatMap((hold) =>
      hold.restored === undefined ? [] : [hold.sinceMs, hold.restored.takenAtMs],
    ),
  ];

  return restoredAtMs.some((atMs) => startedAtMs <= atMs)
    ? {
        state: 'stopped',
        why: 'nixie was restored from a backup, and part of this may have happened. Check before you do it again',
      }
    : null;
}

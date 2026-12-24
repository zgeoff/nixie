import type { WriteTx } from '@heynixie/kernel';
import type { IdleWake } from '../../types.ts';
import type { LoopScope } from '../types.ts';
import { isIdleWakeDue } from './is-idle-wake-due.ts';
import { pickIdleSinceMs } from './pick-idle-since-ms.ts';
import { readThreadRecords } from './read-thread-records.ts';
import { writeNewWake } from './write-new-wake.ts';

// Wakes the thread once it has sat idle for the whole wait, keyed by the idle period it ends, so a
// round that checks again before the wake is read adds nothing. Returns whether it queued a wake.
export async function writeIdleWake(
  tx: WriteTx<LoopScope>,
  threadID: string,
  idleWake: IdleWake,
  zone: string,
): Promise<boolean> {
  const records = await readThreadRecords(tx, threadID);

  const idleSinceMs = pickIdleSinceMs(records);

  if (idleSinceMs === null || !isIdleWakeDue(idleSinceMs, tx.nowMs, idleWake.afterMs)) {
    return false;
  }

  return writeNewWake(tx, {
    threadID,
    key: `clock:${String(idleSinceMs)}`,
    text: idleWake.renderText(tx.nowMs, zone),
  });
}

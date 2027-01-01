import type { WriteTx } from '@heynixie/kernel';
import { frameSystemMessage } from '../render/frame-system-message.ts';
import { toBlockID } from '../render/to-block-id.ts';
import { formatHeartbeatText } from '../time/format-heartbeat-text.ts';
import { formatMessageTime } from '../time/format-message-time.ts';
import type { LoopScope } from '../types.ts';
import { pickHeartbeatAtMs } from './pick-heartbeat-at-ms.ts';
import { pickIdleSinceMs } from './pick-idle-since-ms.ts';
import { readThreadRecords } from './read-thread-records.ts';
import type { LoopRecord } from './types.ts';
import { writeNewWake } from './write-new-wake.ts';

interface IdleThread {
  readonly threadID: string;
  readonly afterMs: number;
  readonly zone: string;

  // The thread's records as the step read them.
  readonly records: readonly LoopRecord[];
}

// Wakes the thread once it has sat idle for the whole wait, keyed by the idle period it ends, so a
// round that checks again before the wake is read adds nothing. Returns whether it queued a wake.
export async function writeHeartbeat(tx: WriteTx<LoopScope>, thread: IdleThread): Promise<boolean> {
  const records = await readThreadRecords(tx, thread.threadID, thread.records);

  const idleSinceMs = pickIdleSinceMs(records);
  const atMs = pickHeartbeatAtMs(records, thread.afterMs);

  if (idleSinceMs === null || atMs === null || atMs > tx.nowMs) {
    return false;
  }

  const text = frameSystemMessage({
    type: 'heartbeat',
    blockID: toBlockID(tx.newID()),
    at: formatMessageTime(tx.nowMs, thread.zone, tx.nowMs),
    body: formatHeartbeatText(thread.afterMs),
  });

  // The key's word is older than the name heartbeat. Another one could repeat a beat after an upgrade.
  return writeNewWake(tx, {
    threadID: thread.threadID,
    key: `clock:${String(idleSinceMs)}`,
    text,
  });
}

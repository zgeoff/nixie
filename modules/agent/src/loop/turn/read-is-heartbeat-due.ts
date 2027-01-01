import type { ReadTx } from '@heynixie/kernel';
import { pickHeartbeatAtMs } from '../state/pick-heartbeat-at-ms.ts';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import type { LoopThread } from './types.ts';

// Whether the thread has sat idle for its whole heartbeat wait, as the records tell it.
export async function readIsHeartbeatDue(
  tx: ReadTx<LoopScope>,
  thread: LoopThread,
  records: readonly LoopRecord[],
): Promise<boolean> {
  const afterMs = await thread.readHeartbeatMs(tx.wired);

  const atMs = pickHeartbeatAtMs(records, afterMs);

  return atMs !== null && atMs <= tx.nowMs;
}

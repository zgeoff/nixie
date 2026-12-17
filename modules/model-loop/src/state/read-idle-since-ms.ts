import type { ReadTx } from '@heynixie/kernel';
import type { LoopScope } from '../types.ts';
import { pickIdleSinceMs } from './pick-idle-since-ms.ts';
import { readThreadRecords } from './read-thread-records.ts';

export async function readIdleSinceMs(
  tx: ReadTx<LoopScope>,
  threadID: string,
): Promise<number | null> {
  const records = await readThreadRecords(tx, threadID);

  return pickIdleSinceMs(records);
}

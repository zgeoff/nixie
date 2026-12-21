import type { ReadTx } from '@heynixie/kernel';
import { readThreadRow } from '../state/read-thread-row.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';

// A feature changes only the threads it opened.
export async function readOwnThread(
  tx: ReadTx<ThreadsScope>,
  feature: string,
  threadID: string,
): Promise<ThreadRow> {
  const thread = await readThreadRow(tx, threadID);

  if (thread === null || thread.feature !== feature) {
    throw new Error(`${feature} has no thread ${threadID}`);
  }

  return thread;
}

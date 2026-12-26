import type { ReadTx } from '@heynixie/kernel';
import type { Selectable } from 'kysely';
import type { ThreadsScope, ThreadsTables } from '../types.ts';

export type ThreadRow = Selectable<ThreadsTables['threads_threads']>;

export async function readThreadRow(
  tx: ReadTx<ThreadsScope>,
  threadID: string,
): Promise<ThreadRow | null> {
  const row = await tx.db
    .selectFrom('threads_threads')
    .selectAll()
    .where('thread_id', '=', threadID)
    .executeTakeFirst();

  return row ?? null;
}

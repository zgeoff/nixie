import type { ReadTx } from '@heynixie/kernel';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopScope } from '../types.ts';
import { parseLoopRecord } from './parse-loop-record.ts';
import type { LoopRecord } from './types.ts';

type OpenedRecord = Extract<LoopRecord, { kind: 'opened' }>;

// The thread's newest transcript, or its newest before a place in the log, or null when it never opened one or was erased whole. An opening
// that lost its words still counts while the thread goes on after it.
export async function readNewestOpening(
  tx: ReadTx<LoopScope>,
  threadID: string,
  beforeSeq: number | null = null,
): Promise<OpenedRecord | null> {
  const row = await tx.db
    .selectFrom('agent_records')
    .selectAll()
    .where('thread_id', '=', threadID)
    .where('kind', '=', LOOP_KINDS.opened)
    .where('seq', '<', beforeSeq ?? Number.MAX_SAFE_INTEGER)
    .orderBy('seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const opened = parseLoopRecord(row);

  if (opened.kind !== 'opened' || !opened.erased) {
    return opened.kind === 'opened' ? opened : null;
  }

  const later = await tx.db
    .selectFrom('agent_records')
    .select('seq')
    .where('thread_id', '=', threadID)
    .where('seq', '>', opened.seq)
    .where('erased', '=', 0)
    .limit(1)
    .executeTakeFirst();

  return later === undefined ? null : opened;
}

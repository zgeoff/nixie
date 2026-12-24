import type { ReadTx } from '@heynixie/kernel';
import type { LoopScope } from '../types.ts';
import { parseLoopRecord } from './parse-loop-record.ts';
import type { LoopRecord } from './types.ts';

// Every record of the thread, in seq order. The rows hold no words, so this reads no payload. known is
// what an earlier read gave, from the thread's start on. A record never changes but for an erasure, so
// only the erased rows and the ones after known are read.
export async function readThreadRecords(
  tx: ReadTx<LoopScope>,
  threadID: string,
  known: readonly LoopRecord[] = [],
): Promise<readonly LoopRecord[]> {
  const knownSeq = known.at(-1)?.seq ?? 0;

  const rows = await tx.db
    .selectFrom('agent_records')
    .selectAll()
    .where((where) =>
      where.or([
        where.and([where('thread_id', '=', threadID), where('seq', '>', knownSeq)]),
        where.and([where('thread_id', '=', threadID), where('erased', '=', 1)]),
      ]),
    )
    .orderBy('seq')
    .execute();

  const read = rows.map((row) => parseLoopRecord(row));

  const erased = new Map(read.map((record) => [record.eventID, record]));

  return [
    ...known.map((record) => erased.get(record.eventID) ?? record),
    ...read.filter((record) => record.seq > knownSeq),
  ];
}

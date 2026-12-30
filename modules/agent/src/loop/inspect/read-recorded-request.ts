import type { ReadTx } from '@heynixie/kernel';
import { sql } from 'kysely';
import { LOOP_KINDS } from '../constants.ts';
import { readThreadRecords } from '../state/read-thread-records.ts';
import type { LoopScope } from '../types.ts';
import type { RecordedRequest } from './types.ts';

// The request of the ID with its thread's records, or null when no turn sent one.
export async function readRecordedRequest(
  tx: ReadTx<LoopScope>,
  requestID: string,
  turnID?: string,
): Promise<RecordedRequest | null> {
  const query = tx.db
    .selectFrom('agent_records')
    .select('thread_id')
    .where('kind', '=', LOOP_KINDS.requestStarted)
    .where('erased', '=', 0)
    .where(sql`json_extract(clear_json, '$.requestID')`, '=', requestID);

  const row = await (
    turnID === undefined
      ? query
      : query.where(sql`json_extract(clear_json, '$.turnID')`, '=', turnID)
  ).executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const records = await readThreadRecords(tx, row.thread_id);

  const started = records.find(
    (record) => record.kind === 'request-started' && record.requestID === requestID,
  );

  return started?.kind === 'request-started' ? { threadID: row.thread_id, records, started } : null;
}

import { erasureFinishedCodec } from '@heynixie/log/erasure';
import type { LogTables, WriteTransaction } from '@heynixie/log/records';
import { sql } from 'kysely';

// True when a forget other than an expiry finished after the claim. A loop step checks only this
// before it reads its records, because it has read no opening yet.
export async function probeForgetFinished(
  tx: WriteTransaction,
  startSequence: number,
): Promise<boolean> {
  const finished = await tx
    .$extendTables<LogTables>()
    .selectFrom('records')
    .select('sequence')
    .where('sequence', '>', startSequence)
    .where('kind', '=', erasureFinishedCodec.kind)
    .where(sql`json_extract(payload, '$.kind')`, '!=', 'expiry')
    .limit(1)
    .executeTakeFirst();

  return finished !== undefined;
}

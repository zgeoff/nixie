import type { LogTables } from '@heynixie/log/records';
import { removeRecordKey } from '@heynixie/log/records';
import { writeKeyStoreCheckpoint } from '@heynixie/log/storage';
import { sql } from 'kysely';
import type { MemoryTables, StoreParts } from '../types';
import { readHeldRecordKeys } from '../utils/record/read-held-record-keys';

export async function removeSavedOfferKeys(parts: StoreParts): Promise<void> {
  const log = parts.context.log;

  const rows = await log.writer.db
    .$extendTables<MemoryTables & LogTables>()
    .selectFrom('memory_versions')
    .innerJoin('records', (join) =>
      join.on((eb) =>
        eb(
          sql`json_extract(memory_versions.checks, '$.offer.sequence')`,
          '=',
          eb.ref('records.sequence'),
        ),
      ),
    )
    .select('records.key_id')
    .where('records.kind', '=', 'memory.image_offered')
    .where('records.key_id', 'is not', null)
    .execute();

  const keyIDs = [...new Set(rows.flatMap((row) => (row.key_id === null ? [] : [row.key_id])))];

  const left = await readHeldRecordKeys(log, keyIDs);

  await left.reduce(
    (removed, keyID) => removed.then(() => removeRecordKey(log, keyID)),
    Promise.resolve(),
  );

  if (keyIDs.length > 0) {
    await writeKeyStoreCheckpoint(log, null);
  }
}

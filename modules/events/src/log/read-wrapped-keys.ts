import type { ReadTransaction } from '@heynixie/storage';
import { EVENTS_OWNER } from './events-owner.ts';
import { readByChunk } from './read-by-chunk.ts';

// Each wrapped data key, under its key ID. A key the log lost has no entry.
export async function readWrappedKeys(
  tx: ReadTransaction,
  keyIDs: readonly string[],
): Promise<ReadonlyMap<string, Uint8Array>> {
  const rows = await readByChunk(keyIDs, (chunk) =>
    EVENTS_OWNER.toTables(tx)
      .selectFrom('events_keys')
      .selectAll()
      .where('key_id', 'in', chunk)
      .execute(),
  );

  return new Map(rows.map((row) => [row.key_id, row.wrapped]));
}

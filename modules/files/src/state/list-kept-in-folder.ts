import { buildOwner } from '@heynixie/storage';
import type { Store } from '@heynixie/storage';
import { sql } from 'kysely';
import { FILES_SERVICE } from '../constants.ts';
import { FILES_MIGRATIONS } from '../schema/files-migrations.ts';
import type { FileContentsTables, FilesTables } from '../types.ts';

const owner = buildOwner<FilesTables & FileContentsTables>(FILES_SERVICE, FILES_MIGRATIONS);
const SEAL_OVERHEAD_BYTES = 28;

interface KeptFile {
  readonly name: string;
  readonly sealedBytes: number | null;
  readonly mediaType: string;
  readonly uploadedAtMs: number;
}

// The name, sealed size, type and upload time of each saved file whose bytes the store itself doesn't
// hold.
// It reads the store with no host, so a backup of a stopped nixie can ask it too.
export async function listKeptInFolder(
  store: Pick<Store, 'withReadTransaction'>,
): Promise<readonly KeptFile[]> {
  const rows = await store.withReadTransaction(async (tx) => {
    const tables = owner.toTables(tx);

    // A store that was never installed whole, or not upgraded yet, may lack the table.
    const found = await sql`SELECT 1 FROM sqlite_schema WHERE name = 'files_files'`.execute(tables);

    if (found.rows.length === 0) {
      return [];
    }

    return tables
      .selectFrom('files_files')
      .select(['file_id', 'bytes', 'media_type', 'staged_at_ms'])
      .where('state', '=', 'saved')
      .where('file_id', 'not in', (query) => query.selectFrom('files_contents').select('file_id'))
      .orderBy('file_id')
      .execute();
  });

  return rows.map((row) => ({
    name: row.file_id,
    sealedBytes: row.bytes === null ? null : row.bytes + SEAL_OVERHEAD_BYTES,
    mediaType: row.media_type ?? 'unknown type',
    uploadedAtMs: row.staged_at_ms,
  }));
}

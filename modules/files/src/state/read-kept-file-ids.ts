import type { ReadTx } from '@heynixie/kernel';
import type { FilesScope } from '../types.ts';

export interface KeptAsked {
  readonly savedBeforeMs: number;
}

// The ID of every file saved before the moment and still kept.
export async function readKeptFileIDs(
  tx: ReadTx<FilesScope>,
  asked: KeptAsked,
): Promise<readonly string[]> {
  const rows = await tx.db
    .selectFrom('files_files')
    .select('file_id')
    .where('state', '=', 'saved')
    .where('saved_at_ms', '<', asked.savedBeforeMs)
    .orderBy('saved_seq')
    .execute();

  return rows.map((row) => row.file_id);
}

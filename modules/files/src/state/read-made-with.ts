import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { FilesScope } from '../types.ts';

// What the file was made with, or null when that is nothing, or the file is unknown or forgotten.
export async function readMadeWith(
  tx: ReadTx<FilesScope>,
  fileID: string,
): Promise<SubjectRef | null> {
  const row = await tx.db
    .selectFrom('files_files')
    .select(['made_with_type', 'made_with_id'])
    .where('file_id', '=', fileID)
    .executeTakeFirst();

  return row === undefined || row.made_with_type === null || row.made_with_id === null
    ? null
    : { type: row.made_with_type, id: row.made_with_id };
}

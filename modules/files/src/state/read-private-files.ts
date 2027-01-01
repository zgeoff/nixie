import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { FILE_SUBJECT_TYPE } from '../constants.ts';
import type { FilesScope } from '../types.ts';

export async function readPrivateFiles(
  tx: ReadTx<FilesScope>,
  item: SubjectRef,
): Promise<readonly SubjectRef[]> {
  const complete = await tx.readIsWhole(['files']);

  if (!complete) {
    throw new Error(
      'nixie could not check private files. Restart nixie to rebuild the file list and try again.',
    );
  }

  const rows = await tx.db
    .selectFrom('files_files')
    .select('file_id')
    .where('made_with_type', '=', item.type)
    .where('made_with_id', '=', item.id)
    .where('is_listed', '=', 0)
    .execute();

  return rows.map((row) => ({ type: FILE_SUBJECT_TYPE, id: row.file_id }));
}

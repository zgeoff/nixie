import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { ReadLegacyOwner } from '../attach-key.ts';
import { FILE_SUBJECT_TYPE } from '../constants.ts';
import type { FilesScope } from '../types.ts';

// New saves name their owner. On an older save the first reference may only
// name something the file shows, so let the saving feature check it.
export async function readPrivateFiles(
  tx: ReadTx<FilesScope>,
  item: SubjectRef,
  legacyOwners: ReadonlyMap<string, ReadLegacyOwner>,
): Promise<readonly SubjectRef[]> {
  const complete = await tx.readIsWhole(['files']);

  if (!complete) {
    throw new Error(
      'nixie could not check private files. Restart nixie to rebuild the file list and try again.',
    );
  }

  const rows = await tx.db
    .selectFrom('files_files')
    .select(['file_id', 'feature', 'has_legacy_reference'])
    .where('made_with_type', '=', item.type)
    .where('made_with_id', '=', item.id)
    .where('is_listed', '=', 0)
    .execute();

  const owned: SubjectRef[] = [];

  for (const row of rows) {
    if (row.has_legacy_reference === 1) {
      const check = legacyOwners.get(row.feature ?? '');

      const confirmed =
        check === undefined
          ? row.feature === item.type.split('.')[0] || item.type === 'kernel.action'
          : await check(tx.wired, item, row.file_id);

      if (!confirmed) {
        continue;
      }
    }

    owned.push({ type: FILE_SUBJECT_TYPE, id: row.file_id });
  }

  return owned;
}

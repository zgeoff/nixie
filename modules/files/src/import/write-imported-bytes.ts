import { buildOwner } from '@heynixie/storage';
import type { WriteTransaction } from '@heynixie/storage';
import { FILES_SERVICE } from '../constants.ts';
import { FILES_MIGRATIONS } from '../schema/files-migrations.ts';
import type { FileContentsTables } from '../types.ts';

const owner = buildOwner<FileContentsTables>(FILES_SERVICE, FILES_MIGRATIONS);

// Puts an imported file's sealed bytes in nixie's own store, in the import's transaction, as the
// store storage keeps them.
export async function writeImportedBytes(
  tx: WriteTransaction,
  fileID: string,
  sealed: Uint8Array,
): Promise<void> {
  await owner
    .toTables(tx)
    .insertInto('files_contents')
    .values({ file_id: fileID, sealed })
    .onConflict((conflict) => conflict.column('file_id').doUpdateSet({ sealed }))
    .execute();
}

import { buildOwner } from '@heynixie/storage';
import type { Store } from '@heynixie/storage';
import { FILES_SERVICE } from '../constants.ts';
import { FILES_MIGRATIONS } from '../schema/files-migrations.ts';
import type { FileContentsTables, FileStorage } from '../types.ts';

// Keeps the sealed bytes in nixie's own store, so one copy of the store holds everything.
export function createStoreStorage(store: Store): FileStorage {
  const owner = buildOwner<FileContentsTables>(FILES_SERVICE, FILES_MIGRATIONS);

  return {
    isInStore: true,
    write: (id, sealed) =>
      store.withWriteTransaction(async (tx) => {
        await owner
          .toTables(tx)
          .insertInto('files_contents')
          .values({ file_id: id, sealed })
          .onConflict((conflict) => conflict.column('file_id').doUpdateSet({ sealed }))
          .execute();
      }),
    read: (id) =>
      store.withReadTransaction(async (tx) => {
        const row = await owner
          .toTables(tx)
          .selectFrom('files_contents')
          .select('sealed')
          .where('file_id', '=', id)
          .executeTakeFirst();

        return row?.sealed ?? null;
      }),
    remove: (id) =>
      store.withWriteTransaction(async (tx) => {
        await owner.toTables(tx).deleteFrom('files_contents').where('file_id', '=', id).execute();
      }),
  };
}

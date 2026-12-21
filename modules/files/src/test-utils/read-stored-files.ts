import { buildOwner } from '@heynixie/storage';
import type { Store } from '@heynixie/storage';
import { FILES_SERVICE } from '../constants.ts';
import { FILES_MIGRATIONS } from '../schema/files-migrations.ts';
import type { FileContentsTables, FilesTables } from '../types.ts';

export interface StoredFiles {
  // Each file nixie has a note of, with its state.
  readonly files: readonly { readonly fileID: string; readonly state: string }[];

  // How many files' bytes the store itself holds.
  readonly contents: number;
}

// What the files service has written to the store, as it last committed it.
export function readStoredFiles(store: Store): Promise<StoredFiles> {
  const owner = buildOwner<FilesTables & FileContentsTables>(FILES_SERVICE, FILES_MIGRATIONS);

  return store.withReadTransaction(async (tx) => {
    const tables = owner.toTables(tx);

    const files = await tables
      .selectFrom('files_files')
      .select(['file_id', 'state'])
      .orderBy('file_id')
      .execute();

    const contents = await tables.selectFrom('files_contents').select('file_id').execute();

    return {
      files: files.map((row) => ({ fileID: row.file_id, state: row.state })),
      contents: contents.length,
    };
  });
}

import { join } from 'node:path';
import type { Store } from '@heynixie/storage';
import { createStore } from '@heynixie/storage';
import { Kysely } from 'kysely';
import { buildSqliteWorkerDialect } from '../sqlite/build-sqlite-worker-dialect.ts';
import { COPY_FILES } from '../write-store-copy.ts';

// A live forget can remove both a file and its inventory row while the copy still needs the file.
export async function readCopiedNames(
  folder: string,
  list: (store: Store) => Promise<readonly string[]>,
): Promise<readonly string[]> {
  const path = join(folder, COPY_FILES.data);

  const openReader = () =>
    new Kysely<unknown>({ dialect: buildSqliteWorkerDialect(path, { readonly: true }) });

  const copy = createStore({
    db: openReader(),
    openReader,
    openScratch: () => new Kysely<unknown>({ dialect: buildSqliteWorkerDialect(':memory:') }),
    onCommitHookError: (error) => {
      throw error;
    },
  });

  try {
    return await list(copy);
  } finally {
    await copy.close();
  }
}

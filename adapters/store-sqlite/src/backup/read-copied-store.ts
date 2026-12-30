import type { Store } from '@heynixie/storage';
import { createStore } from '@heynixie/storage';
import { Kysely } from 'kysely';
import { buildSqliteWorkerDialect } from '../sqlite/build-sqlite-worker-dialect.ts';

export async function readCopiedStore<Result>(
  path: string,
  read: (store: Store) => Promise<Result>,
): Promise<Result> {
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
    return await read(copy);
  } finally {
    await copy.close();
  }
}

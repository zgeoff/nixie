import { openSqliteStore as openSqliteStoreUnwrapped } from '@heynixie/store-sqlite';
import { stopAt } from './stop-at.ts';

export * from '@heynixie/store-sqlite';

// The importer opens the store right after it creates the target file, so this point sees the new,
// empty file before any schema.
export function openSqliteStore(path: string): ReturnType<typeof openSqliteStoreUnwrapped> {
  stopAt('created');

  return openSqliteStoreUnwrapped(path);
}

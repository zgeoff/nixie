import { existsSync } from 'node:fs';
import type { Store } from '@heynixie/storage';
import { createStore } from '@heynixie/storage';
import { Kysely } from 'kysely';
import { buildInlineDialect } from '../sqlite/build-inline-dialect.ts';
import { buildSqliteWorkerDialect } from '../sqlite/build-sqlite-worker-dialect.ts';
import { toSnapshotURL } from '../sqlite/to-snapshot-url.ts';

interface InstalledFile {
  readonly busyTimeoutMs: number | undefined;
}

export async function readStoreFile<Result>(
  path: string,
  read: (store: Store) => Promise<Result>,
  installed?: InstalledFile,
): Promise<Result> {
  const buildDialect = installed === undefined ? buildSqliteWorkerDialect : buildInlineDialect;
  const logged = installed !== undefined && existsSync(`${path}-wal`);

  const openReader = () =>
    new Kysely<unknown>({
      dialect: logged
        ? buildDialect(path, { readonly: true, busyTimeoutMs: installed.busyTimeoutMs })
        : buildDialect(toSnapshotURL(path), { readonly: true, fileURLs: true }),
    });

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

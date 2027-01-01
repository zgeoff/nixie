import type { Store } from '@heynixie/storage';
import { createStore } from '@heynixie/storage';
import { Kysely } from 'kysely';
import type { Dialect } from 'kysely';
import { buildInlineDialect } from '../sqlite/build-inline-dialect.ts';
import { buildSqliteWorkerDialect } from '../sqlite/build-sqlite-worker-dialect.ts';
import { toSnapshotURL } from '../sqlite/to-snapshot-url.ts';

type ReadFile<Result> = (store: Store, db: Kysely<unknown>) => Promise<Result>;

export function readStoreFile<Result>(
  path: string,
  read: ReadFile<Result>,
  source: 'installed' | 'logged' | 'snapshot' = 'snapshot',
): Promise<Result> {
  if (source !== 'logged') {
    const buildDialect = source === 'installed' ? buildInlineDialect : buildSqliteWorkerDialect;

    return readDatabase(
      () => buildDialect(toSnapshotURL(path), { readonly: true, fileURLs: true }),
      read,
    );
  }

  return readDatabase(() => buildInlineDialect(path, { readonly: true }), read);
}

async function readDatabase<Result>(
  buildDialect: () => Dialect,
  read: ReadFile<Result>,
): Promise<Result> {
  const openReader = () => new Kysely<unknown>({ dialect: buildDialect() });
  const db = openReader();

  const copy = createStore({
    db,
    openReader,
    openScratch: () => new Kysely<unknown>({ dialect: buildSqliteWorkerDialect(':memory:') }),
    onCommitHookError: (error) => {
      throw error;
    },
  });

  try {
    return await read(copy, db);
  } finally {
    await copy.close();
  }
}

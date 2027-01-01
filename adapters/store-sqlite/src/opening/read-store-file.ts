import { constants, mkdtempSync, rmSync, statSync } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Store } from '@heynixie/storage';
import { createStore } from '@heynixie/storage';
import { Kysely } from 'kysely';
import type { Dialect } from 'kysely';
import { RESTORE_STAGE_PREFIX } from '../backup/constants.ts';
import { buildInlineDialect } from '../sqlite/build-inline-dialect.ts';
import { buildSqliteWorkerDialect } from '../sqlite/build-sqlite-worker-dialect.ts';
import { toSnapshotURL } from '../sqlite/to-snapshot-url.ts';
import { COPY_FILES } from '../write-store-copy.ts';

type ReadFile<Result> = (store: Store, db: Kysely<unknown>) => Promise<Result>;

export async function readStoreFile<Result>(
  path: string,
  read: ReadFile<Result>,
  source: 'installed' | 'snapshot' = 'snapshot',
): Promise<Result> {
  const installed = source === 'installed';
  const log = installed ? statSync(`${path}-wal`, { throwIfNoEntry: false }) : undefined;

  if (log === undefined || log.size === 0) {
    const buildDialect = installed ? buildInlineDialect : buildSqliteWorkerDialect;

    return readDatabase(
      () => buildDialect(toSnapshotURL(path), { readonly: true, fileURLs: true }),
      read,
    );
  }

  // An immutable connection misses committed WAL pages. A normal read-only connection writes
  // shared memory. Inspect the pair in a private restore folder so a refusal leaves both alone.
  const folder = mkdtempSync(`${path}${RESTORE_STAGE_PREFIX}`);

  try {
    const copy = join(folder, COPY_FILES.data);

    await copyFile(path, copy, constants.COPYFILE_FICLONE);
    await copyFile(`${path}-wal`, `${copy}-wal`, constants.COPYFILE_FICLONE);

    return await readDatabase(() => buildInlineDialect(copy, { readonly: true }), read);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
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

import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { Kysely, Transaction } from 'kysely';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createDatabaseCopy } from '../database/create-database-copy';
import { readQueryRows } from '../read-query-rows';
import { SchemaTooNewError } from '../schema/schema-too-new-error';
import type { BuildSchema, Migration, StoredSchema } from '../types';

export interface RunMigrationsOptions {
  readonly schema: BuildSchema;

  readonly copyDir: string;

  readonly requireWriter?: (tx: Transaction<unknown>) => Promise<void>;
  readonly beforeUpgrade?: (from: number) => Promise<void>;
}

export interface MigrationReport {
  readonly from: number;
  readonly to: number;
  readonly copyPath: string | null;
}

export async function runMigrations(
  db: Kysely<unknown>,
  options: RunMigrationsOptions,
): Promise<MigrationReport> {
  const stored = await createSchemaVersion(db, options);

  const writes = options.schema.migrations.length;

  if (stored.version >= writes) {
    await requireReadableSchema(stored, writes, options.copyDir);

    return { from: stored.version, to: stored.version, copyPath: null };
  }

  if (stored.version > 0) {
    await options.beforeUpgrade?.(stored.version);
  }

  const copyPath = await createCopyBeforeMigration(db, stored.version, options.copyDir);

  await runPendingMigrations(db, options, stored.version);

  return { from: stored.version, to: writes, copyPath };
}

function createSchemaVersion(
  db: Kysely<unknown>,
  options: RunMigrationsOptions,
): Promise<StoredSchema> {
  return db.transaction().execute(async (tx) => {
    await options.requireWriter?.(tx);

    await sql`create table if not exists schema_version (
      id integer primary key check (id = 1),
      version integer not null,
      oldest_reader integer not null
    ) strict`.execute(tx);

    await sql`insert into schema_version (id, version, oldest_reader) values (1, 0, 0)
      on conflict do nothing`.execute(tx);

    const [row] = await readQueryRows(
      sql`select version, oldest_reader from schema_version where id = 1`,
      tx,
      z.object({ version: z.number(), oldest_reader: z.number() }),
    );

    invariant(row);

    return { version: row.version, oldestReader: row.oldest_reader };
  });
}

async function requireReadableSchema(
  stored: StoredSchema,
  writes: number,
  copyDir: string,
): Promise<void> {
  if (writes >= stored.oldestReader) {
    return;
  }

  const restore = await readRestore(copyDir, writes);

  throw new SchemaTooNewError(stored, writes, restore);
}

async function readRestore(copyDir: string, writes: number): Promise<string> {
  const names = await readdir(copyDir);

  const [newest] = names
    .map((name) => ({ name, version: parseCopyVersion(name) ?? Infinity }))
    .filter((copy) => copy.version <= writes)
    .toSorted((left, right) => right.version - left.version);

  if (newest === undefined) {
    return `no copy of schema ${writes} or older sits in ${copyDir}, so restore a backup`;
  }

  return `restore ${join(copyDir, newest.name)}, the copy taken before an upgrade`;
}

const COPY_NAME = /^nixie-schema-(?<version>\d+)\.db$/u;

function parseCopyVersion(name: string): number | null {
  const version = COPY_NAME.exec(name)?.groups?.['version'];

  return version === undefined ? null : Number(version);
}

async function createCopyBeforeMigration(
  db: Kysely<unknown>,
  version: number,
  copyDir: string,
): Promise<string | null> {
  if (version === 0) {
    return null;
  }

  const copyPath = join(copyDir, `nixie-schema-${version}.db`);

  await createDatabaseCopy(db, copyPath);
  await removeOldCopies(copyDir, version);

  return copyPath;
}

const KEPT_COPIES = 3;
const PARTIAL_COPY_NAME = /^nixie-schema-\d+\.db\.partial$/u;

// The copy just written stays even when copies of a higher version sit beside it, as they do after
// a restore of older data. The other kept copies are the ones of the highest schema versions.
async function removeOldCopies(copyDir: string, written: number): Promise<void> {
  const names = await readdir(copyDir);

  const others = names
    .map((name) => ({ name, version: parseCopyVersion(name) }))
    .filter((copy) => copy.version !== null && copy.version !== written)
    .toSorted((left, right) => Number(right.version) - Number(left.version));

  const stale = [
    ...others.slice(KEPT_COPIES - 1).map((copy) => copy.name),
    ...names.filter((name) => PARTIAL_COPY_NAME.test(name)),
  ];

  await Promise.all(stale.map((name) => rm(join(copyDir, name), { force: true })));
}

// SQLite ignores the foreign_keys pragma inside a transaction, so enforcement goes off around the
// migrations. Otherwise a table rebuild's DROP TABLE cascades into its child rows.
async function runPendingMigrations(
  db: Kysely<unknown>,
  options: RunMigrationsOptions,
  from: number,
): Promise<void> {
  await sql`pragma foreign_keys = off`.execute(db);

  try {
    for (const [index, migration] of options.schema.migrations.entries()) {
      if (index >= from) {
        await runMigration(db, options, { index, migration });
      }
    }
  } finally {
    await sql`pragma foreign_keys = on`.execute(db);
  }
}

interface PendingMigration {
  readonly index: number;
  readonly migration: Migration;
}

function runMigration(
  db: Kysely<unknown>,
  options: RunMigrationsOptions,
  pending: PendingMigration,
): Promise<void> {
  return db.transaction().execute(async (tx) => {
    await options.requireWriter?.(tx);
    await pending.migration.up(tx);

    const violations = await sql`pragma foreign_key_check`.execute(tx);

    if (violations.rows.length > 0) {
      throw new Error(
        `migration ${pending.migration.name} leaves ${violations.rows.length} foreign key violations`,
      );
    }

    const version = pending.index + 1;
    const oldestReader = Math.min(options.schema.oldestReader, version);

    const closedAt = await readClosedGate(tx);

    const result = await sql`update schema_version
        set version = ${version}, oldest_reader = ${oldestReader}
        where id = 1 and version = ${pending.index}`.execute(tx);

    if (result.numAffectedRows !== 1n) {
      throw new Error(`schema_version moved during migration ${pending.migration.name}`);
    }

    if (closedAt !== null) {
      await sql`update schema_version
        set open_oldest_reader = ${oldestReader}, oldest_reader = ${Math.max(closedAt, oldestReader)}
        where id = 1`.execute(tx);
    }
  });
}

// While a pause holds the gate closed, the stored oldest reader stays raised. The value the
// migration gives the open gate moves to open_oldest_reader, so the resume reopens to it.
async function readClosedGate(tx: Transaction<unknown>): Promise<number | null> {
  const columns = await readQueryRows(
    sql`select name from pragma_table_info('schema_version') where name = 'open_oldest_reader'`,
    tx,
    z.object({ name: z.string() }),
  );

  if (columns.length === 0) {
    return null;
  }

  const [row] = await readQueryRows(
    sql`select oldest_reader, open_oldest_reader from schema_version where id = 1`,
    tx,
    z.object({ oldest_reader: z.number(), open_oldest_reader: z.number().nullable() }),
  );

  invariant(row);

  return row.open_oldest_reader === null ? null : row.oldest_reader;
}

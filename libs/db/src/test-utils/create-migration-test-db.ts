import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readTestTemplate } from '@heynixie/testing';
import { Kysely } from 'kysely';
import type { Logger } from 'kysely';
import { runMigrations } from '../migration/run-migrations';
import { nixieSchema } from '../schema/nixie-schema';
import { buildSqliteWorkerDialect } from '../sqlite/build-sqlite-worker-dialect';
import type { Migration } from '../types';
import { readRunPrefix } from './read-run-prefix';

export interface MigrationTestDB extends AsyncDisposable {
  readonly db: Kysely<unknown>;
  readonly directory: string;
}

// A database in a folder of its own, migrated up to just before `before`, or through every migration
// when `before` is left out. `log` sees each statement the returned database runs.
export async function createMigrationTestDB(
  options: { readonly before?: Migration; readonly log?: Logger } = {},
): Promise<MigrationTestDB> {
  const count =
    options.before === undefined
      ? nixieSchema.migrations.length
      : nixieSchema.migrations.indexOf(options.before);

  if (count === -1) {
    throw new Error('The migration to stop before is not registered in the nixie schema');
  }

  const templateDir = await readMigrationTemplate(count);
  const prefix = await readRunPrefix();
  const directory = await mkdtemp(join(tmpdir(), `${prefix}nixie-migration-`));

  try {
    await cp(templateDir, directory, { recursive: true });
  } catch (error) {
    await rm(directory, { recursive: true, force: true });

    throw error;
  }

  const db = new Kysely<unknown>({
    dialect: buildSqliteWorkerDialect(join(directory, 'nixie.db')),
    log: options.log ?? [],
  });

  return {
    db,
    directory,
    [Symbol.asyncDispose]: async () => {
      try {
        await db.destroy();
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
  };
}

const repoRoot = join(import.meta.dir, '..', '..', '..', '..');

// Running every migration costs a test about 250 ms, so each count of migrations is built once into
// a template, and each test copies it. A worker looks each template up once: the lookup hashes every
// input file.
const templates = new Map<number, Promise<string>>();

function readMigrationTemplate(count: number): Promise<string> {
  const cached = templates.get(count);

  if (cached !== undefined) {
    return cached;
  }

  const template = readTestTemplate({
    name: `nixie-db-${String(count)}-migrations`,
    root: repoRoot,
    inputs: ['libs/db/src/**/*', 'bun.lock'],
    write: (building) => writeMigratedDB(building, count),
  });

  templates.set(count, template);

  return template;
}

async function writeMigratedDB(directory: string, count: number): Promise<void> {
  const db = new Kysely<unknown>({
    dialect: buildSqliteWorkerDialect(join(directory, 'nixie.db')),
  });

  try {
    const schema =
      count === nixieSchema.migrations.length
        ? nixieSchema
        : { migrations: nixieSchema.migrations.slice(0, count), oldestReader: 0 };

    await runMigrations(db, { schema, copyDir: directory });
  } finally {
    await db.destroy();
  }
}

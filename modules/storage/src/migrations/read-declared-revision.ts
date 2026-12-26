import {
  DummyDriver,
  Kysely,
  SqliteAdapter,
  SqliteIntrospector,
  SqliteQueryCompiler,
} from 'kysely';
import type { DeclaredRevision, Migration } from '../types.ts';

// What each migration compiled to, kept for the life of the process, because a check and a run of the
// migrations each read every one.
const revisions = new WeakMap<Migration, DeclaredRevision>();

// Checksums the SQL and parameters that up compiles to. The first read of a migration runs up twice
// with no database, and throws when the runs differ, such as with a fresh random ID. It can miss the
// time, which may not change between the runs; no-domain-io refuses a clock read in a module instead.
export async function readDeclaredRevision(migration: Migration): Promise<DeclaredRevision> {
  const known = revisions.get(migration);

  if (known !== undefined) {
    return known;
  }

  const revision = await compileRevision(migration);

  revisions.set(migration, revision);

  return revision;
}

async function compileRevision(migration: Migration): Promise<DeclaredRevision> {
  const first = await readCompiledQueries(migration);
  const second = await readCompiledQueries(migration);

  if (first.content !== second.content) {
    throw new Error(
      'up compiles to different SQL or parameters on each run; pass fixed values, never a fresh ID or the time',
    );
  }

  return {
    migration,
    checksum: new Bun.CryptoHasher('sha256').update(first.content).digest('hex'),
    statements: first.statements,
  };
}

interface CompiledQueries {
  readonly content: string;
  readonly statements: readonly string[];
}

async function readCompiledQueries(migration: Migration): Promise<CompiledQueries> {
  const compiled: { sql: string; parameters: readonly unknown[] }[] = [];

  const dry = new Kysely<unknown>({
    dialect: {
      createAdapter: () => new SqliteAdapter(),
      createDriver: () => new DummyDriver(),
      createIntrospector: (db) => new SqliteIntrospector(db),
      createQueryCompiler: () => new SqliteQueryCompiler(),
    },
    log: (event) => {
      compiled.push({ sql: event.query.sql, parameters: event.query.parameters });
    },
  });

  try {
    await migration.up(dry);
  } finally {
    await dry.destroy();
  }

  return {
    content: JSON.stringify({ name: migration.name, compiled }, (_key, value: unknown) =>
      typeof value === 'bigint' ? `${String(value)}n` : value,
    ),
    statements: compiled.map((query) => query.sql),
  };
}

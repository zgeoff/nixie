import { Database } from 'bun:sqlite';
import { onTestFinished } from 'bun:test';
import { buildSQLiteDialect } from '@zgeoff/kysely-bun-sqlite';
import { Kysely } from 'kysely';
import type { CompiledQuery } from 'kysely';
import { createStore } from '../create-store.ts';
import { readDeclaredRevision } from '../migrations/read-declared-revision.ts';
import type { OwnerSchema, Store } from '../types.ts';

// A store on a test's own in-memory database.
export interface TestStore extends Store {
  // The database file as it would sit on disk, for checks that a value left no trace. Call scrub
  // first, as production does after an erasure.
  readonly readBytes: () => Uint8Array;

  // Starts a new recording of the statements the store runs, and returns the list it fills. The
  // recording before it ends.
  readonly recordStatements: () => readonly CompiledQuery[];
}

export interface TestStoreOptions {
  // Gets each error a commit hook threw. Without it, the store behaves as in production (the write
  // returns its result and the later hooks run), and the test fails at its end with every error.
  readonly onCommitHookError?: (error: unknown) => void;
}

// One migrated template per owner list and migration content, built once per test process and
// kept as bytes. Concurrent callers share one build.
const templates = new Map<string, Promise<Uint8Array>>();

// A store on its own in-memory copy of the owners' migrated template, on the real SQLite engine.
// The test's end closes it.
export async function createTestStore(
  owners: readonly OwnerSchema[],
  options: TestStoreOptions = {},
): Promise<TestStore> {
  const key = await readTemplateKey(owners);

  const template = templates.get(key) ?? buildTemplate(key, owners);

  const bytes = await template;

  const database = Database.deserialize(bytes, { strict: true });

  database.run('pragma foreign_keys = on');

  // As in production, so a deleted value leaves no trace in free pages.
  database.run('pragma secure_delete = on');

  const hookErrors: unknown[] = [];
  const recording: { statements: CompiledQuery[] | null } = { statements: null };

  const store = openStore(
    database,
    options.onCommitHookError ??
      ((error) => {
        hookErrors.push(error);
      }),
    (statement) => {
      recording.statements?.push(statement);
    },
  );

  onTestFinished(async () => {
    await store.close();

    if (hookErrors.length > 0) {
      throw new AggregateError(
        hookErrors,
        'a commit hook threw during the test; pass onCommitHookError to expect it',
      );
    }
  });

  return {
    ...store,
    readBytes: () => database.serialize(),
    recordStatements: () => {
      const statements: CompiledQuery[] = [];

      recording.statements = statements;

      return statements;
    },
  };
}

async function readTemplateKey(owners: readonly OwnerSchema[]): Promise<string> {
  const parts = await Promise.all(
    owners.map(async (owner) => [
      owner.name,
      await Promise.all(
        owner.migrations.map(async (migration) => {
          const revision = await readDeclaredRevision(migration);

          return revision.checksum;
        }),
      ),
    ]),
  );

  return JSON.stringify(parts);
}

function buildTemplate(key: string, owners: readonly OwnerSchema[]): Promise<Uint8Array> {
  const building = migrateTemplate(owners);

  templates.set(key, building);

  return building;
}

async function migrateTemplate(owners: readonly OwnerSchema[]): Promise<Uint8Array> {
  const database = new Database(':memory:', { strict: true });

  const store = openStore(database, rethrowError, () => {});

  try {
    const result = await store.runMigrations(owners, 0);

    if (result.kind === 'refused') {
      throw new Error(
        `the test template did not migrate: ${result.owner} ${result.reason}: ${result.detail}`,
      );
    }

    return database.serialize();
  } finally {
    await store.close();
  }
}

// The store owns the database: closing the store closes it.
function openStore(
  database: Database,
  onCommitHookError: (error: unknown) => void,
  onStatement: (statement: CompiledQuery) => void,
): Store {
  const store = createStore({
    db: new Kysely<unknown>({
      dialect: buildSQLiteDialect(database),
      log: (event) => {
        onStatement(event.query);
      },
    }),
    onCommitHookError,
  });

  return {
    ...store,
    close: async () => {
      await store.close();

      database.close();
    },
  };
}

function rethrowError(error: unknown): never {
  throw error;
}

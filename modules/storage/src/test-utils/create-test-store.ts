import { Database } from 'bun:sqlite';
import { onTestFinished } from 'bun:test';
import type { CompiledQuery } from 'kysely';
import { readDeclaredRevision } from '../migrations/read-declared-revision.ts';
import type { OwnerSchema, Store } from '../types.ts';
import { openCrashableStore } from './open-crashable-store.ts';

// A store on a test's own in-memory database.
export interface TestStore extends Store {
  // The database file as it would sit on disk, for checks that a value left no trace. Call scrub
  // first, as production does after an erasure.
  readonly readBytes: () => Uint8Array;

  // Starts a new recording of the statements the store runs, and returns the list it fills. The
  // recording before it ends.
  readonly recordStatements: () => readonly CompiledQuery[];

  // Leaves at once what killing the process leaves, and returns the store as the next process opens
  // it: a transaction in flight has rolled back, and none of its hooks runs. No call of this store
  // settles again. Safe to call inside a transaction or a commit hook.
  readonly crash: () => TestStore;
}

export interface TestStoreOptions {
  // Gets each error a commit hook threw. Without it, the store behaves as in production (the write
  // returns its result and the later hooks run), and the test fails at its end with every error.
  readonly onCommitHookError?: (error: unknown) => void;

  // The bytes of a data file to open a copy of, as they stand, in place of the owners' template.
  readonly bytes?: Uint8Array;
}

// What the test's end closes: the one store that has not crashed, then every database.
interface OpenedStores {
  readonly databases: Database[];
  close: () => Promise<void>;
}

// A store on its own in-memory copy of the owners' migrated template, on the real SQLite engine.
// The test's end closes it.
export async function createTestStore(
  owners: readonly OwnerSchema[],
  options: TestStoreOptions = {},
): Promise<TestStore> {
  const bytes =
    options.bytes === undefined
      ? await readOwnersTemplate(owners)
      : buildRollbackJournalCopy(options.bytes);

  const hookErrors: unknown[] = [];
  const opened: OpenedStores = { databases: [], close: () => Promise.resolve() };

  const store = openTestStore(
    bytes,
    options.onCommitHookError ??
      ((error) => {
        hookErrors.push(error);
      }),
    opened,
  );

  onTestFinished(makeCloseStores(opened, hookErrors));

  return store;
}

// One migrated template per owner list and migration content, built once per test process and
// kept as bytes. Concurrent callers share one build.
const templates = new Map<string, Promise<Uint8Array>>();

async function readOwnersTemplate(owners: readonly OwnerSchema[]): Promise<Uint8Array> {
  const key = await readTemplateKey(owners);

  return templates.get(key) ?? buildTemplate(key, owners);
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

  const crashable = openCrashableStore(database, {
    onCommitHookError: rethrowError,
    onStatement: () => {},
  });

  try {
    const result = await crashable.store.runMigrations(owners, 0);

    if (result.kind === 'refused') {
      throw new Error(
        `the test template did not migrate: ${result.owner} ${result.reason}: ${result.detail}`,
      );
    }

    return database.serialize();
  } finally {
    await crashable.store.close();

    database.close();
  }
}

function rethrowError(error: unknown): never {
  throw error;
}

// SQLite can't open a database in memory whose header asks for a write-ahead log. Bytes 18 and 19 of
// the header hold the journal mode: 2 is a write-ahead log, and 1 a rollback journal.
// https://www.sqlite.org/fileformat2.html#file_format_version_numbers
function buildRollbackJournalCopy(bytes: Uint8Array): Uint8Array {
  const copy = new Uint8Array(bytes);

  copy.fill(1, 18, 20);

  return copy;
}

function openTestStore(
  bytes: Uint8Array,
  onCommitHookError: (error: unknown) => void,
  opened: OpenedStores,
): TestStore {
  const database = Database.deserialize(bytes, { strict: true });

  opened.databases.push(database);
  database.run('pragma foreign_keys = on');

  // As in production, so a deleted value leaves no trace in free pages.
  database.run('pragma secure_delete = on');

  const recording: { statements: CompiledQuery[] | null } = { statements: null };

  const crashable = openCrashableStore(database, {
    onCommitHookError,
    onStatement: (statement) => {
      recording.statements?.push(statement);
    },
  });

  opened.close = crashable.store.close;

  return {
    ...crashable.store,
    readBytes: () => database.serialize(),
    recordStatements: () => {
      const statements: CompiledQuery[] = [];

      recording.statements = statements;

      return statements;
    },
    crash: () => {
      crashable.crash();

      return openTestStore(database.serialize(), onCommitHookError, opened);
    },
  };
}

// Bun 1.5 keeps each onTestFinished callback, and all it can reach, until the process ends. So the
// cleanup lets go of the stores that it closes, and is made out here, where it can reach nothing else.
function makeCloseStores(opened: OpenedStores, hookErrors: readonly unknown[]) {
  return async (): Promise<void> => {
    const close = opened.close;

    opened.close = () => Promise.resolve();

    await close();

    for (const database of opened.databases.splice(0)) {
      database.close();
    }

    if (hookErrors.length > 0) {
      throw new AggregateError(
        hookErrors,
        'a commit hook threw during the test; pass onCommitHookError to expect it',
      );
    }
  };
}

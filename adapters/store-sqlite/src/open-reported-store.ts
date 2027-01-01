import { statSync } from 'node:fs';
import type { Feature, KeyRing, PartReport } from '@heynixie/kernel';
import type { Store } from '@heynixie/storage';
import { createStore } from '@heynixie/storage';
import { toSettledResult } from '@zgeoff/std';
import { Kysely, sql } from 'kysely';
import type { Dialect } from 'kysely';
import invariant from 'tiny-invariant';
import { readStoreDamage } from './checks/read-store-damage.ts';
import { openWriterLock } from './open-writer-lock.ts';
import type { HeldWriterLock } from './open-writer-lock.ts';
import { readInstalledFile } from './opening/read-installed-file.ts';
import { buildSqliteWorkerDialect } from './sqlite/build-sqlite-worker-dialect.ts';
import { isDamageError } from './sqlite/is-damage-error.ts';
import { isLockError } from './sqlite/is-lock-error.ts';

export interface SqliteStore extends Store {
  // Resolves once the thread that runs the queries has ended and nobody closed the store. Every call
  // to the store fails from then on.
  readonly ended: Promise<void>;

  // Whether the whole store is free of damage. The store reads and writes meanwhile, and a scrub or a
  // close waits until the read ends, because a scrub fails while a reader holds the log.
  readonly readDamage: () => Promise<PartReport>;
}

export type OpenStore =
  | { readonly kind: 'opened'; readonly store: SqliteStore }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string }
  | { readonly kind: 'locked'; readonly path: string }
  | { readonly kind: 'hard-linked'; readonly path: string }
  | {
      readonly kind: 'unreadable';
      readonly path: string;
      readonly reason: string;

      // The file holds no whole database, so trying again can't open it.
      readonly isDamaged?: true;
    };

export interface ReportedStoreOptions {
  readonly installation?: {
    readonly features: readonly Feature[];
    readonly keyRing?: KeyRing;
    readonly isReplacing?: true;
  };

  // Gets each error a commit hook threw. The write that queued the hook still returns its result.
  readonly onCommitHookError: (error: unknown) => void;

  // A writer lock the caller already holds on this path, which outlives the store's close. Left
  // out, the store takes its own and releases it on close.
  readonly writerLock?: HeldWriterLock;

  // How long a query waits while another program locks the store. Left out, it is 5 seconds.
  readonly busyTimeoutMs?: number;

  // Makes what runs the queries. Left out, a thread of its own runs them.
  readonly buildDialect?: typeof buildSqliteWorkerDialect;
}

// Holds the writer lock for as long as the store is open. Queries run on a worker thread, so a long
// one leaves the event loop free.
export async function openReportedStore(
  path: string,
  options: ReportedStoreOptions,
): Promise<OpenStore> {
  invariant(
    options.writerLock === undefined || options.writerLock.path === path,
    'the writer lock guards another path',
  );

  const checked =
    options.installation === undefined
      ? null
      : await readInstalledFile(path, options.installation, options.busyTimeoutMs);

  if (checked !== null && checked.kind !== 'checked') {
    return checked;
  }

  const lock = options.writerLock ?? openWriterLock(path);

  if (lock.kind !== 'held') {
    return lock;
  }

  const release = options.writerLock === undefined ? lock.release : () => {};

  if (checked !== null && !checked.probeUnchanged(lock.realPath)) {
    release();

    return {
      kind: 'refused',
      reason: 'store-changed',
      detail:
        'The store changed before nixie acquired its lock. Stop other writers, then try again',
    };
  }

  // A second hard link is a second name for the same file whose lock file would differ.
  if (readLinkCount(lock.realPath) > 1) {
    release();

    return { kind: 'hard-linked', path };
  }

  const ended = Promise.withResolvers<void>();
  const buildDialect = options.buildDialect ?? buildSqliteWorkerDialect;

  const opened = await openDatabase(path, () =>
    buildDialect(
      lock.realPath,
      {
        secureDelete: true,
        ...(options.busyTimeoutMs === undefined ? {} : { busyTimeoutMs: options.busyTimeoutMs }),
      },
      ended.resolve,
    ),
  );

  if (opened.kind !== 'opened') {
    release();

    return opened;
  }

  const store = createStore({
    db: opened.db,
    openReader: () =>
      new Kysely<unknown>({ dialect: buildDialect(lock.realPath, { readonly: true }) }),
    openScratch: () => new Kysely<unknown>({ dialect: buildDialect(':memory:') }),
    onCommitHookError: options.onCommitHookError,
  });

  const life: { closing: Promise<void> | undefined; reading: Promise<unknown> } = {
    closing: undefined,
    reading: Promise.resolve(),
  };

  return {
    kind: 'opened',
    store: {
      ...store,
      ended: ended.promise,
      readDamage: () => {
        if (life.closing !== undefined) {
          return Promise.reject(new Error('the store is closed'));
        }

        const reading = readStoreDamage(lock.realPath);

        life.reading = toSettledResult(reading);

        return reading;
      },
      scrub: async () => {
        await life.reading;

        await store.scrub();
      },

      // The first call closes the store and then releases the lock; every later call shares it.
      close: () => {
        if (store.isInTransaction()) {
          return store.close();
        }

        life.closing ??= closeAndRelease(store, life.reading, release);

        return life.closing;
      },
    },
  };
}

function readLinkCount(realPath: string): number {
  return statSync(realPath, { throwIfNoEntry: false })?.nlink ?? 0;
}

// Secure delete overwrites deleted content, so an erased value leaves no trace in free pages.
async function openDatabase(
  path: string,
  buildDialect: () => Dialect,
): Promise<
  { kind: 'opened'; db: Kysely<unknown> } | Extract<OpenStore, { kind: 'locked' | 'unreadable' }>
> {
  const db = new Kysely<unknown>({ dialect: buildDialect() });

  try {
    const journal = await sql`pragma journal_mode`.execute(db);

    const [row] = journal.rows;

    if (
      typeof row === 'object' &&
      row !== null &&
      'journal_mode' in row &&
      row.journal_mode === 'wal'
    ) {
      return { kind: 'opened', db };
    }

    await db.destroy();

    return {
      kind: 'unreadable',
      path,
      reason: 'the store needs a file on disk that can use a write-ahead log',
    };
  } catch (error) {
    await db.destroy();

    // Another program may lock the store's own file without the writer lock.
    if (isLockError(error)) {
      return { kind: 'locked', path };
    }

    return {
      kind: 'unreadable',
      path,
      reason: formatError(error),
      ...(isDamageError(error) ? { isDamaged: true } : {}),
    };
  }
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function closeAndRelease(
  store: Store,
  reading: Promise<unknown>,
  release: () => void,
): Promise<void> {
  try {
    await reading;

    await store.close();
  } finally {
    release();
  }
}

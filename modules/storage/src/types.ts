import type { Kysely, Transaction } from 'kysely';
import type { transactionBrand } from './constants.ts';

// A read transaction. Opaque outside storage: narrow it to your tables with your owner's toTables.
export interface ReadTransaction {
  readonly [transactionBrand]: 'read' | 'write';
}

export interface SavepointOptions {
  // Lets a write inside that joins it run with no savepoint of its own. When a joined write throws,
  // the savepoint rolls back at its end and rethrows that error, even when work caught it. A write
  // transaction covers the writes on its own handle the same way.
  readonly covers?: boolean;

  // Runs work in the covering savepoint or write transaction this handle belongs to, with no
  // savepoint of its own, and opens one as usual on a handle of a savepoint that covers nothing.
  readonly joins?: boolean;
}

export interface WriteTransaction extends ReadTransaction {
  // Rolls back only work's writes when work throws, drops the commit hooks queued inside it, then
  // rethrows. Work that waits outside the database fails the whole write transaction, never the
  // savepoint alone: the savepoint's promise is left with the abandoned work.
  readonly withSavepoint: <T>(
    work: (tx: WriteTransaction) => Promise<T>,
    options?: SavepointOptions,
  ) => Promise<T>;

  // Runs hook after the transaction commits, in queue order, before the store starts its next
  // transaction. Never runs after a rollback, or for a savepoint that rolled back.
  readonly queueCommitHook: (hook: () => void) => void;

  // Aborts, with the OutsideWaitError as its reason, the moment the store sees the work wait outside
  // the database, before the write rejects. The same signal on every handle of one write. Never
  // aborts when the write ends any other way.
  readonly signal: AbortSignal;
}

// Every table of an owner is an object type. Write the tables as an interface or a type alias.
export type TableShapes<Tables> = { readonly [K in keyof Tables]: object };

export interface Migration {
  // Unique within its owner and never reused. The ledger records it with a checksum of the SQL
  // that up compiles to, so an edited released migration is refused.
  readonly name: string;

  // Runs in the migration transaction; name every object `<owner>_*`. Each start dry-runs it with no
  // database (no rows read), so make it finish on no rows and pass only fixed values: never a fresh
  // ID (refused) or the time (lint refuses the clock; two dry runs in one millisecond can't see it).
  readonly up: (db: Kysely<unknown>) => Promise<void>;
}

// What the migration runner needs from an owner.
export interface OwnerSchema {
  // Lowercase letters and digits, starting with a letter.
  readonly name: string;
  readonly migrations: readonly Migration[];
}

// One migration as the store records it: position counts from 0 within its owner.
export interface OwnerRevision {
  readonly owner: string;
  readonly position: number;
  readonly name: string;
  readonly checksum: string;
}

export interface Owner<Tables extends TableShapes<Tables>> extends OwnerSchema {
  // The transaction typed over this owner's tables only.
  readonly toTables: (tx: ReadTransaction) => Transaction<Tables>;
}

// One schema object: a table, an index, a view or a trigger. definition is the engine's text for
// it, so an altered object reads as changed.
export interface CatalogEntry {
  readonly type: string;
  readonly name: string;
  readonly table: string;
  readonly definition: string;
}

export interface AppliedRevision {
  readonly owner: string;
  readonly name: string;
}

export type MigrationRefusal =
  | 'malformed-owner'
  | 'reserved-owner'
  | 'duplicate-owner'
  | 'duplicate-revision'
  | 'edited-revision'
  | 'database-ahead'
  | 'foreign-schema-change'
  | 'untracked-schema'
  | 'revision-failed'
  | 'commit-failed';

export interface Refused {
  readonly kind: 'refused';
  readonly reason: MigrationRefusal;
  readonly owner: string;
  readonly detail: string;
}

export interface MigrationsRead {
  readonly ran: number;
  readonly pending: number;
  readonly refusal: Refused | null;
}

export type MigrationResult =
  | {
      readonly kind: 'migrated';
      readonly applied: readonly AppliedRevision[];

      // Owners the ledger knows that no schema in this run declares. Their objects stay untouched.
      readonly dormant: readonly string[];
    }
  | Refused;

export interface CopyMark {
  readonly copyID: string;
  readonly takenAtMs: number;

  // The highest seq of the log when the copy was taken, which orders copies even when the clock went
  // backwards between them.
  readonly seq: number;

  // The lines of history the store was on, oldest first. Each restore starts a new line, so two
  // copies with the same seq can hold different histories.
  readonly lines: readonly StoreLine[];
}

export interface StoreLine {
  readonly lineID: string;

  // The first seq of the log on this line.
  readonly fromSeq: number;
}

export interface CopyRequest {
  readonly copyID: string;
  readonly takenAtMs: number;
  readonly dataPath: string;
  readonly apartPath: string;

  // A random ID for the first line of a store that has none yet.
  readonly lineID: string;

  // The tables whose rows go in the second file alone, such as the keys of sealed content.
  readonly apart: readonly string[];

  // The column whose highest value orders copies, such as the log's seq.
  readonly seqFrom: { readonly table: string; readonly column: string };
}

export interface Store {
  // Commits when work resolves, then runs its hooks; rolls back and rethrows when it rejects, or with
  // OutsideWaitError when the store sees it wait outside the database. Every handle refuses work
  // after its transaction ends. Refuses a call inside another transaction; use a commit hook.
  readonly withWriteTransaction: <T>(work: (tx: WriteTransaction) => Promise<T>) => Promise<T>;

  // Refuses every write inside work.
  readonly withReadTransaction: <T>(work: (tx: ReadTransaction) => Promise<T>) => Promise<T>;

  // True inside the work of a transaction, so a port that waits on the outside world can refuse.
  readonly isInTransaction: () => boolean;

  // ran counts what the store ran across every owner, given or not. pending counts what these owners
  // would still run on a store that ran some, so a caller can copy it first: 0 for a new store, and
  // beside a refusal, which is what runMigrations would refuse them with.
  readonly readMigrations: (owners: readonly OwnerSchema[]) => Promise<MigrationsRead>;

  // Runs as one transaction. On any refusal the database and the ledger stay as they were.
  readonly runMigrations: (
    owners: readonly OwnerSchema[],
    atMs: number,
  ) => Promise<MigrationResult>;

  // Call outside a transaction, after an erasure commits. Leaves no deleted value in the database
  // file or its write-ahead log, and throws while a reader holds the log.
  readonly scrub: () => Promise<void>;

  // Copies the store as it stands at one moment into two new files, and returns the mark that both
  // carry. The store reads and writes meanwhile, but scrub throws. Refused inside a transaction.
  readonly writeCopy: (request: CopyRequest) => Promise<CopyMark>;

  // The mark of the copy this store was opened from, until removeCopyMark; null for a store that is
  // no copy.
  readonly readCopyMark: () => Promise<CopyMark | null>;
  readonly removeCopyMark: () => Promise<void>;

  // The newest line of history the store is on, which each restore starts afresh; null for a store
  // that no copy or restore has given a line yet.
  readonly readLineID: () => Promise<string | null>;

  // Waits for the transaction that holds the store. Refused inside a transaction.
  readonly close: () => Promise<void>;
}

// What an engine adapter hands storage.
export interface StoreEngine {
  readonly db: Kysely<unknown>;

  // Opens a read-only connection of its own on the store's file, so a long read holds up no write.
  readonly openReader: () => Kysely<unknown>;

  // Opens a connection on an empty database of its own, for work on other files.
  readonly openScratch: () => Kysely<unknown>;

  // Gets each error a commit hook threw. The write that queued the hook still returns its result.
  readonly onCommitHookError: (error: unknown) => void;
}

// One recorded revision in the ledger.
export interface LedgerRow {
  readonly owner: string;
  readonly position: number;
  readonly name: string;
  readonly checksum: string;
}

// A migration with the SQL it compiles to, read without running it on the store.
export interface DeclaredRevision {
  readonly migration: Migration;
  readonly checksum: string;
  readonly statements: readonly string[];
}

export interface DeclaredOwner {
  readonly owner: string;
  readonly revisions: readonly DeclaredRevision[];
}

export interface MigrationStep {
  readonly owner: string;
  readonly position: number;
  readonly checksum: string;
  readonly migration: Migration;
}

export type MigrationPlan =
  | {
      readonly kind: 'plan';
      readonly steps: readonly MigrationStep[];
      readonly dormant: readonly string[];
    }
  | Refused;

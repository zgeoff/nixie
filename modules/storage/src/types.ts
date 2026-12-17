export type SqlValue = string | number | bigint | Uint8Array | null;

// What a read returns. The caller parses each field it needs, so no row type is taken on trust.
export type SqlRow = Readonly<Record<string, SqlValue>>;

// Valid only inside the transaction or savepoint that handed it out. Every call throws once that
// scope ends, so work after an await cannot write outside it.
export interface Sql {
  readonly run: (text: string, ...params: SqlValue[]) => { changes: number };
  readonly get: (text: string, ...params: SqlValue[]) => SqlRow | undefined;
  readonly all: (text: string, ...params: SqlValue[]) => SqlRow[];

  // A throw inside work rolls back only work's writes, then rethrows.
  readonly savepoint: <T>(work: (sql: Sql) => T) => T;
}

// One schema object: a table, an index, a view or a trigger. definition is the engine's text for
// it, so an altered object reads as changed.
export interface CatalogEntry {
  readonly type: string;
  readonly name: string;
  readonly table: string;
  readonly definition: string;
}

export interface Store {
  // Commits when work returns. Rolls back every write, schema changes included, when work throws,
  // then rethrows the error work threw. Refuses work that returns a promise, and a nested call.
  readonly transaction: <T>(work: (sql: Sql) => T) => T;

  // Every schema object outside the engine's own, in any order.
  readonly readCatalog: (sql: Sql) => readonly CatalogEntry[];

  // The one way to write an object named storage_*, which ordinary statements may read and never
  // write. Runs one statement inside the given transaction, with every other rule still applied.
  // Only the migration runner calls it.
  readonly writeLedger: (sql: Sql, text: string, ...params: SqlValue[]) => { changes: number };

  // Call outside a transaction, after an erasure commits. Leaves no deleted value in the database
  // file or its write-ahead log.
  readonly scrub: () => void;
  readonly close: () => void;
}

export interface Revision {
  // Unique within its owner and never reused. The ledger records it with a checksum of the
  // statements, so an edited released revision is refused.
  readonly name: string;
  readonly statements: readonly string[];
}

export interface Schema {
  // Lowercase letters and digits. Every schema object the owner creates starts with `<owner>_`.
  readonly owner: string;
  readonly revisions: readonly Revision[];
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

export type MigrationResult =
  | {
      readonly kind: 'migrated';
      readonly applied: readonly AppliedRevision[];

      // Owners the ledger knows that no schema in this run declares. Their objects stay untouched.
      readonly dormant: readonly string[];
    }
  | {
      readonly kind: 'refused';
      readonly reason: MigrationRefusal;
      readonly owner: string;
      readonly detail: string;
    };

// One recorded revision in the ledger.
export interface LedgerRow {
  readonly owner: string;
  readonly position: number;
  readonly name: string;
  readonly checksum: string;
}

export interface MigrationStep {
  readonly owner: string;
  readonly position: number;
  readonly name: string;
  readonly checksum: string;
  readonly statements: readonly string[];
}

export type MigrationPlan =
  | {
      readonly kind: 'plan';
      readonly steps: readonly MigrationStep[];
      readonly dormant: readonly string[];
    }
  | {
      readonly kind: 'refused';
      readonly reason: MigrationRefusal;
      readonly owner: string;
      readonly detail: string;
    };

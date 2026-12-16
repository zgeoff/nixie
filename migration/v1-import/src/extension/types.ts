import type { EventLog } from '@heynixie/events';
import type { Sql } from '@heynixie/storage';
import type { V1Value } from '../source/types.ts';

export type { V1Value } from '../source/types.ts';

// What a feature importer reads: a private, read-only copy of the stopped v1 source, opened only
// after every source check passed. v1's own tables are reachable through `all` and `get`.
export interface V1Source {
  // The last v1 record's time. v1 records no stop time, so this is the latest moment v1 is known to
  // have run.
  readonly head: { readonly recordedAtMs: number };
  readonly all: (text: string, ...params: V1Value[]) => unknown[];
  readonly get: (text: string, ...params: V1Value[]) => unknown;

  // Opens a value a v1 feature sealed itself under one of v1's record keys, such as a memory
  // version's text, with the additional data v1 bound it to. The key never leaves the import.
  readonly openSealed: (
    keyID: string,
    sealed: Uint8Array,
    additionalData: string,
  ) => Promise<V1Opened>;
}

// missing: the key is gone from v1's key store, as a finished forget leaves it. unreadable: the key
// does not open the value, or the value is damaged.
export type V1Opened =
  | { readonly kind: 'open'; readonly bytes: Uint8Array }
  | { readonly kind: 'missing' }
  | { readonly kind: 'unreadable' };

// The staged v2 store, after v1 history is imported and before activation.
export interface StagedStore {
  // One synchronous write transaction. Pass `sql` and `log` to `importEvents`.
  readonly transaction: <T>(work: (sql: Sql, log: EventLog) => T) => T;

  // The imported event that holds a v1 record. v2 `seq` equals the v1 sequence.
  readonly eventIDOf: (sequence: number) => string;

  // The v2 actors the import created, one per role, and the ID used for v1 system records.
  readonly actors: {
    readonly ownerID: string;
    readonly assistantID: string;
    readonly systemID: string;
  };
}

export interface Refusal {
  // Stable, kebab-case, owned by the importer that returns it.
  readonly code: string;

  // A sentence that says what was found and how to get past it.
  readonly detail: string;
}

export interface Mismatch {
  readonly what: string;
  readonly detail: string;
}

export interface ImportReport {
  readonly counts: Readonly<Record<string, number>>;

  // Rows read and deliberately not imported, each with its reason, such as a withdrawn task trigger.
  readonly excluded: readonly {
    readonly table: string;
    readonly rows: number;
    readonly reason: string;
  }[];

  // The v1 sequences of readable records the importer erased, because v2's forget would have erased
  // them. The history check expects each of these to read as erased.
  readonly erasedHistory?: readonly number[];
}

export interface FeatureImporter {
  // The importer's name, used in reports and refusals.
  readonly name: string;

  // Every v1 table this importer accounts for, row by row. A table is claimed by exactly one
  // importer, or the import refuses.
  readonly tables: readonly string[];

  // Before any write. An empty list lets the import go on.
  readonly check: (source: V1Source) => Promise<readonly Refusal[]>;

  // Writes the feature's state as events through `importEvents`, in the staged store.
  readonly run: (source: V1Source, target: StagedStore) => Promise<ImportReport>;

  // After every importer ran. Reads the staged store and the source; any mismatch refuses activation.
  readonly verify: (source: V1Source, target: StagedStore) => Promise<readonly Mismatch[]>;
}

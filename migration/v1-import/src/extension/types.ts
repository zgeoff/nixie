import type { EventLog, Reference } from '@heynixie/events';
import type { FileStorage } from '@heynixie/files';
import type { ReadTransaction, WriteTransaction } from '@heynixie/storage';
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

  // Opens a value that v1's vault kept in keys.db itself, such as a password, by its key ID and the
  // column that v1 packed it for.
  readonly openKept: (keyID: string, column: string) => Promise<V1Opened>;
}

// A gone record key is missing when the owner forgot its record, discarded as v1's routine cleanup,
// and lost with neither: list a lost value as lost, never as forgotten. A gone key no record names
// is absent, and the feature's own v1 rows say whether v1 forgot it.
type V1Opened =
  | { readonly kind: 'open'; readonly bytes: Uint8Array }
  | { readonly kind: 'missing' }
  | { readonly kind: 'discarded' }
  | { readonly kind: 'lost' }
  | { readonly kind: 'absent' }
  | { readonly kind: 'unreadable' };

// The staged v2 store, after v1 history is imported and before activation.
export interface StagedStore {
  // One write transaction. Pass `tx` and `log` to `importEvents`. Open sealed v1 values and plan
  // before it: no outside I/O while the store is held.
  readonly write: <T>(work: (tx: WriteTransaction, log: EventLog) => Promise<T>) => Promise<T>;
  readonly read: <T>(work: (tx: ReadTransaction, log: EventLog) => Promise<T>) => Promise<T>;

  // The storage that nixie runs with. Write a file's sealed bytes through it before you open the
  // transaction that names the file, so no event names a file that isn't there. Read them back
  // outside a transaction too. A refused import takes each file away again.
  readonly files: FileStorage;

  // The imported event that holds a v1 record. v2 `seq` equals the v1 sequence.
  readonly eventIDOf: (sequence: number) => string;

  // The actors the import minted, one per role, and the ID used for v1 system records.
  readonly actors: {
    readonly ownerID: string;
    readonly assistantID: string;
    readonly systemID: string;
  };

  // The digest of the text that the named feature's own transactions make once nixie runs, so an
  // imported record can hold a key that the feature finds.
  readonly fingerprint: (feature: string, text: string) => string;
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

// What became of the rows of one claimed table. A table v2 rebuilds from imported events, such as
// a projection, cache or index, gives its reason in place of counts.
export type TableAccount =
  | {
      readonly kind: 'rows';
      readonly imported: number;
      readonly skipped: number;
      readonly pending: number;
      readonly unrepresentable: number;
    }
  | { readonly kind: 'derived'; readonly reason: string };

export interface ImportReport {
  readonly counts: Readonly<Record<string, number>>;

  // By claimed table, including a table another importer claims whose rows this one settles. All
  // accounts for a table add up to its source rows, or the import refuses rows-unaccounted.
  readonly accounted: Readonly<Record<string, TableAccount>>;

  // Rows read and deliberately not imported, each with its reason, such as a withdrawn task trigger.
  readonly excluded: readonly {
    readonly table: string;
    readonly rows: number;
    readonly reason: string;
  }[];

  // The v1 sequences of readable records the importer erased, because v2's forget would have erased
  // them. The history check expects each of these to read as erased.
  readonly erasedHistory?: readonly number[];

  // Anything here refuses the whole import before row accounts, conversion and verify, and no
  // target is left. Use it for what only the staged history shows, such as a lost key on kept data.
  readonly refusals?: readonly Refusal[];

  // What the import keeps in history but no v2 read shows the owner, such as the image of a v1
  // message that has no words, or what stays there after you forget the item it names. The manifest
  // lists each one, so nothing goes out of sight unsaid.
  readonly unseen?: readonly Unseen[];

  // What the owner has to do before v2 can use what came over, in the order to do it, such as a
  // client to set. The manifest lists each one among its follow-ups. Name things by ID.
  readonly byHand?: readonly string[];
}

export interface Unseen {
  readonly what: string;
  readonly detail: string;
}

// One v2 operation acted during the conversion window, as the owner or the assistant. The window
// runs on the staged store under the real policy, and nothing in it sends.
export interface ConversionSession {
  readonly act: (
    role: 'owner' | 'assistant',
    operation: string,
    input: unknown,
  ) => Promise<ConversionResult>;
}

// done: applied. asked: the policy asked, so the change waits as an open question for the owner.
// refused, denied and invalid: not applied, with the reason the operation or the policy gave.
export type ConversionResult =
  | { readonly kind: 'done'; readonly value: unknown }
  | { readonly kind: 'asked'; readonly questionShortID: string }
  | { readonly kind: 'refused'; readonly detail: string }
  | { readonly kind: 'denied'; readonly detail: string }
  | { readonly kind: 'invalid'; readonly detail: string };

// One v1 definition, named by its v1 ID. Its detail holds none of its content, but for what the user
// needs to finish it by hand, such as two prices to pick from.
export interface ConversionItem {
  readonly what: string;
  readonly detail: string;
}

export interface ConversionReport {
  readonly applied: readonly ConversionItem[];

  // Waiting as an open question for the owner, such as a rule change that widens access.
  readonly pending: readonly ConversionItem[];

  // v2 cannot hold it yet; the owner finishes it in the app or through Nix.
  readonly unrepresentable: readonly ConversionItem[];

  // By claimed table, for the rows the conversion settled, such as rules that wait as questions.
  readonly accounted?: Readonly<Record<string, TableAccount>>;

  // Anything here refuses the whole import, and no target is left.
  readonly refusals?: readonly Refusal[];
}

export interface FeatureImporter {
  // The importer's name, used in reports and refusals.
  readonly name: string;

  // Every v1 table this importer accounts for, row by row. A table is claimed by exactly one
  // importer, or the import refuses.
  readonly tables: readonly string[];

  // Before any write. An empty list lets the import go on.
  readonly check: (source: V1Source) => Promise<readonly Refusal[]>;

  // Before history is written: references each v1 record's history event gains, by v1 sequence,
  // such as a copies reference to the feature record v1 copied the record into.
  readonly historyReferences?: (
    source: V1Source,
  ) => Promise<ReadonlyMap<number, readonly Reference[]>>;

  // Writes the feature's state as events through `importEvents`, in the staged store.
  readonly run: (source: V1Source, target: StagedStore) => Promise<ImportReport>;

  // After every importer ran, once: converts v1 definitions through v2 operations in the conversion
  // window, such as rules, skills and instructions.
  readonly convert?: (source: V1Source, session: ConversionSession) => Promise<ConversionReport>;

  // After the conversion window. Reads the staged store and the source; any mismatch refuses
  // activation.
  readonly verify: (source: V1Source, target: StagedStore) => Promise<readonly Mismatch[]>;
}

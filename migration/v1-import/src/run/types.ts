import type { EventLog, JsonObject, KeyRing } from '@heynixie/events';
import type { ImportRecord } from '@heynixie/events/import';
import type { FileStorage } from '@heynixie/files';
import type { ReadTransaction, Store, WriteTransaction } from '@heynixie/storage';
import type {
  ConversionReport,
  ConversionSession,
  FeatureImporter,
  ImportReport,
  Refusal,
  StagedStore,
  Unseen,
  V1Source,
} from '../extension/types.ts';
import type { OpenedRecord } from '../history/build-history-imports.ts';
import type { HistoryGaps } from '../history/collect-history-gaps.ts';
import type { KeyState } from '../history/collect-key-states.ts';
import type { TableEntry } from '../source/collect-table-inventory.ts';
import type { SealedOpener } from '../source/create-sealed-opener.ts';
import type { V1Snapshot } from '../source/read-v1-snapshot.ts';
import type { V1Database } from '../source/types.ts';
import type { Fingerprint } from '../types.ts';
import type { FollowUp } from './collect-follow-ups.ts';
import type { GivenAccount } from './collect-unaccounted-rows.ts';

// The distribution the import writes for: how it opens its root key file and its store, and how
// its kernel creates an installation. The distribution builds it with createKernelTarget from its
// own plan, so the import runs the features that distribution wires.
export interface ImportTarget {
  readonly openKeyRing: (rootKeyPath: string) => OpenedKeyRing;
  readonly openStore: (path: string) => Promise<OpenedTargetStore>;

  // The storage that nixie runs with over the files folder, or why nixie would refuse the folder
  // beside this data file and this root key. It writes nothing.
  readonly openFiles: (options: ImportOptions) => OpenedFiles;

  // Creates the installation on an empty store, runs both steps of the import around what the
  // distribution fills it with, while nothing fires or sends, then activates it and closes the
  // store. A throw from a step comes out unchanged and leaves the store staged, so no start runs it.
  readonly create: (creation: Creation) => Promise<CreateOutcome>;

  // Once the import ends, imported or refused, closes what staging opened beside the store, such as
  // a search index, and returns a line for each part still closing.
  readonly close: () => Promise<readonly string[]>;
}

type OpenedFiles =
  | { readonly kind: 'opened'; readonly storage: FileStorage }
  | { readonly kind: 'refused'; readonly detail: string };

export interface Creation {
  readonly store: Store;
  readonly keyRing: KeyRing;
  readonly actors: readonly ImportedActor[];

  // The storage that the distribution's features write their files through while the import runs.
  readonly files: FileStorage;

  // Writes v1's old events, before the distribution's starter rules make the first new one.
  readonly writeHistory: (staged: StagedTarget) => Promise<void>;

  // Converts v1's definitions under those rules, and checks the whole import.
  readonly writeDefinitions: (staged: StagedTarget) => Promise<ImportSummary>;
}

// What the import runs with: the distribution's staging target, and the importer of each area.
export interface ImportPlan {
  readonly target: ImportTarget;
  readonly importers: readonly FeatureImporter[];
}

export interface ImportSettings {
  // The stopped v1 data directory, for what a v1 feature kept in files beside its database.
  readonly sourceDir: string;

  // The IANA zone the owner's v1 task schedules ran in, or null when v1 had none.
  readonly ownerZone: string | null;

  // The definitions folder v1 last read, or null when it read none. The import reads it once.
  readonly definitionsDir: string | null;

  // The config.yaml v1 last started with, or null when the import was given none. Its importer
  // reads it once, and reports that it read nothing when it is null.
  readonly v1ConfigFile: string | null;
}

export type OpenedTargetStore =
  | { readonly kind: 'opened'; readonly store: Store }
  | { readonly kind: 'refused'; readonly detail: string };

// v1 has no actor IDs of its own, so the import mints one per role, once; the installation keeps
// them, and no later start mints them again.
export interface ImportedActor {
  readonly role: 'owner' | 'assistant';
  readonly id: string;
  readonly label: string;
}

// An actor the distribution declares that the import did not bring, such as the host, minted when
// the import staged.
export interface GeneratedActor {
  readonly role: string;
  readonly id: string;
  readonly label: string;
}

type CreateOutcome =
  | { readonly kind: 'created'; readonly installationID: string }
  | { readonly kind: 'refused'; readonly detail: string };

// The staged store while the import runs, on a host with no worker and no send.
export interface StagedTarget {
  readonly generatedActors: readonly GeneratedActor[];
  readonly write: <T>(work: (tx: WriteTransaction, log: EventLog) => Promise<T>) => Promise<T>;
  readonly read: <T>(work: (tx: ReadTransaction, log: EventLog) => Promise<T>) => Promise<T>;

  // Runs the work in the conversion window, where each act runs on the staged host with every send
  // held back.
  readonly convert: <T>(
    work: (session: ConversionSession) => Promise<T>,
  ) => Promise<
    | { readonly kind: 'converted'; readonly value: T }
    | { readonly kind: 'refused'; readonly detail: string }
  >;
}

// What both steps of the import write with.
export interface StagedParts {
  readonly actors: readonly ImportedActor[];
  readonly files: StagedStore['files'];
  readonly fingerprint: StagedStore['fingerprint'];
}

// What the first step wrote, which the second step checks.
export interface WrittenHistory {
  readonly kind: 'written';
  readonly records: readonly ImportRecord[];
  readonly eventIDs: ReadonlyMap<number, string>;

  // each importer's report, in the order of the importers
  readonly reports: readonly ImportReport[];
}

export interface ImportSummary {
  readonly sourceFingerprint: string;
  readonly manifest: JsonObject;
}

export type OpenedKeyRing =
  | { readonly kind: 'opened'; readonly keyRing: KeyRing }
  | { readonly kind: 'refused'; readonly detail: string };

export interface ImportOptions {
  // The stopped v1 data directory. Never written.
  readonly sourceDir: string;

  // The v1 deployment key file: base64 of 32 bytes.
  readonly keyFile: string;

  // sha256sum output of nixie.db and keys.db, taken right after the final v1 stopped.
  readonly fingerprintFile: string;

  // The v2 data file to create. Must not exist.
  readonly targetPath: string;

  // The v2 root key file the distribution starts with.
  readonly targetKeyFile: string;

  // The folder that nixie keeps the files' sealed bytes in. Must be empty, or not exist.
  readonly filesDir: string;
}

interface ExcludedRows {
  readonly table: string;
  readonly rows: number;
  readonly reason: string;
}

// What the import did with every v1 table, record and actor: printed for the owner, and kept with
// the installation at activation.
export interface ImportManifest {
  readonly sourceFingerprint: Fingerprint;
  readonly head: number | null;

  // The owner and the assistant, whose IDs the imported history names.
  readonly actors: readonly ImportedActor[];

  // Every other actor the distribution declares, minted when the import staged.
  readonly generatedActors: readonly GeneratedActor[];
  readonly counts: Readonly<Record<string, number>>;
  readonly tables: readonly TableEntry[];
  readonly excluded: readonly ExcludedRows[];
  readonly history: HistoryGaps;

  // Each importer's conversion of v1 definitions, by importer name.
  readonly conversions: Readonly<Record<string, Omit<ConversionReport, 'refusals' | 'accounted'>>>;

  // What each importer says became of the rows of each table it claims; they reconcile with
  // the table's source rows.
  readonly accounts: readonly GivenAccount[];

  // What each importer kept in history that no v2 read shows the owner.
  readonly unseen: readonly (Unseen & { readonly importer: string })[];
  readonly followUps: readonly FollowUp[];
}

interface Imported {
  readonly kind: 'imported';
  readonly installationID: string;
  readonly manifest: ImportManifest;
}

export interface Refused {
  readonly kind: 'refused';
  readonly code: string;
  readonly detail: string;
  readonly refusals: readonly Refusal[];
}

export type ImportOutcome = Imported | Refused;

// One import run's inputs once the fingerprint parsed and the deployment key loaded.
export interface ImportRun {
  readonly options: ImportOptions;
  readonly importers: readonly FeatureImporter[];
  readonly target: ImportTarget;
  readonly fingerprint: Fingerprint;
  readonly opener: SealedOpener;
}

// The source after every check passed: what the staged import writes from.
export interface CheckedSource {
  readonly kind: 'checked';
  readonly snapshot: V1Snapshot;
  readonly keyStates: ReadonlyMap<number, KeyState>;
  readonly opened: ReadonlyMap<number, OpenedRecord>;
  readonly source: V1Source;
  readonly tables: readonly TableEntry[];
}

// A sandbox that v1 left on the sandbox host, whose name there is its ID, and what v1 made it for.
export interface V1Sandbox {
  readonly sandboxID: string;
  readonly owner: string;
}

// The private copies of both v1 databases.
export interface V1Copies {
  readonly nixie: V1Database;
  readonly keys: V1Database;
}

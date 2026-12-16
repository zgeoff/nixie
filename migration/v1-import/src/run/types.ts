import type { AnyFeature } from '@heynixie/core';
import type { KeyRing } from '@heynixie/events';
import type { FeatureImporter, Refusal, V1Source } from '../extension/types.ts';
import type { OpenedRecord } from '../history/build-history-imports.ts';
import type { KeyState } from '../history/collect-key-states.ts';
import type { SealedOpener } from '../source/create-sealed-opener.ts';
import type { V1Snapshot } from '../source/read-v1-snapshot.ts';
import type { V1Database } from '../source/types.ts';
import type { Fingerprint } from '../types.ts';

// The distribution the import writes for: its features, and how it opens its root key file. The
// command that runs the import supplies it, so this package needs no particular distribution.
export interface ImportTarget {
  readonly features: readonly AnyFeature[];
  readonly openKeyRing: (rootKeyPath: string) => OpenedKeyRing;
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
}

interface ExcludedRows {
  readonly table: string;
  readonly rows: number;
  readonly reason: string;
}

export interface Imported {
  readonly kind: 'imported';
  readonly installationID: string;
  readonly head: number | null;
  readonly counts: Readonly<Record<string, number>>;
  readonly excluded: readonly ExcludedRows[];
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
}

// The private copies of both v1 databases.
export interface V1Copies {
  readonly nixie: V1Database;
  readonly keys: V1Database;
}

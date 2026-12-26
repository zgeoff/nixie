// The stable codes an import refuses with. Each refusal also carries a sentence that says how to get
// past it.
export type RefusalCode =
  | 'source-missing'
  | 'source-incomplete'
  | 'source-unclean'
  | 'source-running'
  | 'source-restoring'
  | 'key-missing'
  | 'key-wrong'
  | 'key-lost'
  | 'key-contradicted'
  | 'fingerprint-missing'
  | 'fingerprint-invalid'
  | 'fingerprint-mismatch'
  | 'schema-unsupported'
  | 'erasure-open'
  | 'purge-pending'
  | 'source-paused'
  | 'record-unreadable'
  | 'kind-unsupported'
  | 'table-unported'
  | 'table-unknown'
  | 'table-claimed-twice'
  | 'target-exists'
  | 'target-in-source'
  | 'files-folder'
  | 'hold-open'
  | 'source-damaged'
  | 'staging-failed'
  | 'verify-failed';

export interface Refusal {
  readonly code: RefusalCode;
  readonly detail: string;
}

// SHA-256 of each v1 database file, as hex, taken right after the final v1 stopped.
export interface Fingerprint {
  readonly nixieDB: string;
  readonly keysDB: string;
}

// One row of v1's `records` table, as stored.
export interface V1Record {
  readonly sequence: number;
  readonly recordedAtMs: number;
  readonly kind: string;
  readonly thread: string | null;
  readonly stepKey: string | null;
  readonly parent: number | null;
  readonly contentSource: string | null;
  readonly decision: string | null;
  readonly promptCause: string | null;
  readonly snapshotHash: string;
  readonly personaVersion: string | null;
  readonly jobVersion: string | null;
  readonly proposalID: string | null;
  readonly approvalID: string | null;
  readonly actionHash: string | null;
  readonly payload: string;
  readonly keyID: string | null;
  readonly sealed: Uint8Array | null;
}

export interface V1Attachment {
  readonly sequence: number;
  readonly position: number;
  readonly sealed: Uint8Array;
}

// The finished erasures that explain why a key is gone, read from v1's `erasure.finished` and
// `erasure.started` records.
export interface V1FinishedErasure {
  readonly erasureID: string;
  readonly kind: string;
  readonly startedSequence: number;
  readonly finishedSequence: number;
  readonly finishedAtMs: number;
  readonly keyIDs: readonly string[];
  readonly keyThread: string | null;
  readonly keyFamily: string | null;

  // The records whose threads the erasure's session cleanup names: a forgotten record, the calls
  // that hold its brief, or the wakes that show a connection's mail or a text.
  readonly cleanupSequences: readonly number[];

  // What a `record` erasure forgot: the record's sequence, as text. Null for other erasures.
  readonly targetID: string | null;
}

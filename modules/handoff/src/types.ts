export interface Refused<Code extends string> {
  readonly kind: 'refused';
  readonly code: Code;
  readonly reason: string;
}

// What both the takeover and a start refuse in a data folder before they write to it.
export type DataRefusalCode =
  | 'files-missing'
  | 'key-mismatch'
  | 'key-rows-missing'
  | 'key-store-empty'
  | 'schema-mismatch';

export type KeyFileRefusalCode = 'key-missing';

export type TakeoverRefusalCode =
  | DataRefusalCode
  | KeyFileRefusalCode
  | 'already-handed-off'
  | 'content-missing'
  | 'copy-damaged'
  | 'erasure-open'
  | 'expected-source-invalid'
  | 'io-failed'
  | 'projection-behind'
  | 'source-held'
  | 'source-incomplete'
  | 'source-not-stopped'
  | 'source-restoring'
  | 'source-running'
  | 'source-stale'
  | 'target-exists'
  | 'target-in-source';

export type StartRefusalCode =
  | DataRefusalCode
  | KeyFileRefusalCode
  | 'io-failed'
  | 'not-handed-off'
  | 'target-mismatch'
  | 'writer-held';

export type PassedOverReason = 'not-a-reminder' | 'recurring' | 'spent';

// An armed v1 schedule the takeover leaves behind, and why.
export interface PassedOver {
  readonly definitionID: string;
  readonly reason: PassedOverReason;
}

// One v1 reminder occurrence the working copy now owns, under v1's own dedupe key.
export interface TakenOccurrence {
  readonly key: string;
  readonly definitionID: string;
  readonly reminderHash: string;
  readonly dueAt: string;
}

export interface Delivery {
  readonly key: string;
  readonly note: string;
  readonly dueAt: string;
}

// 'repeat' means the destination already held this key.
export type Receipt = 'accepted' | 'repeat';

export interface Destination {
  readonly accept: (delivery: Delivery, signal: AbortSignal) => Promise<Receipt>;
}

// The SHA-256 of each v1 database, in lowercase hex.
export interface SourceFingerprint {
  readonly 'nixie.db': string;
  readonly 'keys.db': string;
}

export type Parsed<Input> =
  | { readonly kind: 'valid'; readonly input: Input }
  | { readonly kind: 'invalid'; readonly issue: string };

// A call a host offers its callers: parse checks input from outside, and run does the work.
export interface Operation<Input, Output> {
  readonly parse: (input: unknown) => Parsed<Input>;
  readonly run: (input: Input) => Promise<Output>;
}

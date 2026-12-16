import type { Schema, Sql } from '@heynixie/storage';

export type JsonValue = null | boolean | number | string | readonly JsonValue[] | JsonObject;

export interface JsonObject {
  readonly [key: string]: JsonValue;
}

// What an event is about, or what a reference points at, such as { type: 'reminder', id }.
export interface Ref {
  readonly type: string;
  readonly id: string;
}

// An explicit link from one event to something else, kept as its own row. Its target need not
// exist in the log.
export interface Reference {
  readonly role: string;
  readonly target: Ref;
}

export interface AttachmentDraft {
  readonly attachmentID: string;
  readonly bytes: Uint8Array;
}

export interface EventDraft {
  readonly kind: string;
  readonly subject: Ref;
  readonly references?: readonly Reference[];

  // Encrypted under the event's own key, and destroyed by erasure.
  readonly payload: JsonObject;

  // Stored unencrypted and kept after erasure, so it must hold no personal content: only what the
  // system needs to say what it did, such as a tool name or a decision.
  readonly open?: JsonObject;
  readonly attachments?: readonly AttachmentDraft[];
}

export interface AppendDraft extends EventDraft {
  readonly eventID: string;
  readonly atMs: number;
  readonly actorID: string;
}

export interface AttachmentInfo {
  readonly attachmentID: string;
  readonly sizeBytes: number;
}

export interface ErasedState {
  readonly kind: 'erased';

  // null only for an event imported as already erased at an unknown time.
  readonly erasedAtMs: number | null;
}

// Readable for every event, whether or not the feature that wrote it is installed.
export interface EventEnvelope {
  readonly eventID: string;
  readonly seq: number;
  readonly atMs: number;
  readonly actorID: string;
  readonly kind: string;
  readonly subject: Ref;
  readonly references: readonly Reference[];
  readonly open: JsonObject | null;
  readonly origin: 'native' | 'imported';
  readonly payload: { readonly kind: 'present' } | ErasedState;

  // Empty once the event is erased.
  readonly attachments: readonly AttachmentInfo[];
}

export interface EventQuery {
  // Events with a greater seq, in seq order. Defaults to 0, the start of the log.
  readonly afterSeq?: number;

  // At most this many. Defaults to 100.
  readonly limit?: number;
  readonly subject?: Ref;
}

export type PayloadRead =
  | { readonly kind: 'present'; readonly payload: JsonObject }
  | ErasedState
  | { readonly kind: 'missing' };

// Erasure deletes an event's attachments, so an erased one reads as missing.
export type AttachmentRead =
  | { readonly kind: 'present'; readonly bytes: Uint8Array }
  | { readonly kind: 'missing' };

// An event as a projection sees it: the envelope with its payload opened.
export interface ProjectedEvent extends EventEnvelope {
  readonly data: JsonObject;
}

// A projection sees each appended event of the kinds it lists, and gives the same rows live as in a
// rebuild. forget leaves what apply then forget would leave at the event's place in seq order: it
// clears what the event wrote or replaced and keeps what a later event wrote, reading the envelope.
export interface Projection {
  readonly owner: string;
  readonly name: string;

  // Change it whenever apply or the projection's tables change, to force a rebuild.
  readonly version: string;
  readonly kinds: readonly string[];

  // Deletes every row the projection wrote.
  reset: (sql: Sql) => void;
  apply: (sql: Sql, event: ProjectedEvent) => void;
  forget: (sql: Sql, event: EventEnvelope) => void;
}

// Wraps each event's data key under a root key the host holds. Both calls are synchronous, so
// append and erase run inside the caller's transaction. unwrap throws on a key it didn't wrap.
export interface KeyRing {
  // Seals and opens a fixed value, so the log can tell whether this is the root key it was made with.
  readonly check: { seal: () => Uint8Array; matches: (sealed: Uint8Array) => boolean };
  wrap: (keyID: string, key: Uint8Array) => Uint8Array;
  unwrap: (keyID: string, wrapped: Uint8Array) => Uint8Array;

  // A keyed digest of the value for one purpose, such as a feature name, so a stored digest of
  // user text can't be matched against guesses without the root key. Always 32 bytes.
  fingerprint: (purpose: string, value: Uint8Array) => Uint8Array;
}

export type EraseTarget = { readonly eventID: string } | { readonly subject: Ref };

export interface Eraser {
  readonly actorID: string;
  readonly atMs: number;
}

export interface EraseResult {
  readonly erasedEventIDs: readonly string[];
}

export type KeyRingCheck =
  | { readonly kind: 'matched' }
  | { readonly kind: 'mismatched' }
  | { readonly kind: 'unbound' };

export type ProjectionSync =
  | {
      readonly kind: 'synced';
      readonly rebuilt: readonly { owner: string; name: string; throughSeq: number }[];
    }
  | { readonly kind: 'duplicate-projection'; readonly owner: string; readonly name: string }
  | {
      readonly kind: 'failed';
      readonly owner: string;
      readonly name: string;

      // The event the rebuild stopped at, or null when it failed before reaching one.
      readonly eventID: string | null;
      readonly detail: string;
    };

export interface EventLog {
  readonly schema: Schema;

  // Reports whether this key ring is the one the log was bound to. Call it before any write, and
  // refuse to go on unless it reports matched.
  checkKeyRing: (sql: Sql) => KeyRingCheck;

  // Records this key ring's check value, once, when the log is created.
  bindKeyRing: (sql: Sql) => { readonly kind: 'bound' } | { readonly kind: 'already-bound' };

  // Throws on a malformed draft or a kind no projection lists, which rolls back the caller's transaction.
  append: (sql: Sql, draft: AppendDraft) => EventEnvelope;

  // Destroys the payload, attachments and key of each matching event, and of each event with a
  // 'copies' reference to a matching subject, keeps the envelopes, and appends one events.erased.
  // Call the store's scrub after the transaction commits.
  erase: (sql: Sql, target: EraseTarget, by: Eraser) => EraseResult;
  read: (sql: Sql, query: EventQuery) => readonly EventEnvelope[];
  readEvent: (sql: Sql, eventID: string) => EventEnvelope | null;
  readPayload: (sql: Sql, eventID: string) => PayloadRead;
  readAttachment: (sql: Sql, attachmentID: string) => AttachmentRead;

  // Resets and replays, in one savepoint each, every projection whose recorded version is missing
  // or differs, and records its version.
  syncProjections: (sql: Sql) => ProjectionSync;
}

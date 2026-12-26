import type { ReadTransaction, WriteTransaction } from '@heynixie/storage';
import type { Generated, Transaction } from 'kysely';

export type JsonValue = null | boolean | number | string | readonly JsonValue[] | JsonObject;

export interface JsonObject {
  readonly [key: string]: JsonValue;
}

// What an event is about, or what a reference points at. type is '<owner>.<name>', such as
// 'reminders.reminder', and only the owner's own kinds may name it as their subject.
export interface SubjectRef {
  readonly type: string;
  readonly id: string;
}

// A subject whose words its feature dropped, every one, is still present.
export type SubjectState = 'present' | 'erased' | 'unknown';

// An explicit link from one event to something else, kept as its own row. Its target need not
// exist in the log. A forget of the target takes a 'copies'. A 'quotes' repeats the target to a model
// or a thread, and goes with it on an expiry too.
export interface Reference {
  readonly role: string;
  readonly target: SubjectRef;
}

export interface AttachmentDraft {
  readonly attachmentID: string;
  readonly bytes: Uint8Array;
}

export interface AppendDraft {
  readonly eventID: string;
  readonly atMs: number;
  readonly actorID: string;
  readonly kind: string;
  readonly subject: SubjectRef;

  // The subject's short ID, given only on an event that first names the subject. Every envelope of
  // the subject shows it from then on.
  readonly shortID?: string | null;
  readonly references?: readonly Reference[];

  // Stored unsealed and kept after erasure, so it must hold none of the user's words: only IDs,
  // states, digests and times.
  readonly clear?: JsonObject;

  // Sealed under the event's own key, and destroyed by erasure.
  readonly payload: JsonObject;
  readonly attachments?: readonly AttachmentDraft[];
}

export interface AttachmentInfo {
  readonly attachmentID: string;
  readonly sizeBytes: number;
}

// Readable for every event, whether or not the feature that wrote it is installed.
export interface EventEnvelope {
  readonly eventID: string;
  readonly seq: number;
  readonly atMs: number;
  readonly actorID: string;
  readonly kind: string;
  readonly subject: SubjectRef;
  readonly shortID: string | null;
  readonly references: readonly Reference[];
  readonly clear: JsonObject;

  // An erased event whose clear fields no longer opened, so clear reads as empty.
  readonly isClearLost?: true;
  readonly origin: 'native' | 'imported';

  // Whether the payload is still here. erasedAtMs is null for an event imported as already erased at
  // an unknown time.
  readonly payload: PayloadState;

  // Empty once the event is erased.
  readonly attachments: readonly AttachmentInfo[];
}

export type PayloadState = { readonly kind: 'present' } | ErasedPayload;

// forget: you forgot it, or something it copies. expiry: an old result went, with what quotes it.
// dropped: its feature removed the words for room.
export type WhyErased = 'forget' | 'expiry' | 'dropped';

export interface ErasedPayload {
  readonly kind: 'erased';
  readonly erasedAtMs: number | null;

  // null for an event imported as already erased, which reads as forgotten.
  readonly why: WhyErased | null;
}

export interface EventQuery {
  // Events with a greater seq, in seq order. Defaults to 0, the start of the log.
  readonly afterSeq?: number;

  // At most this many. Defaults to 100.
  readonly limit?: number;
  readonly subject?: SubjectRef;
}

export type PayloadRead =
  | { readonly kind: 'present'; readonly payload: JsonObject }
  | ErasedPayload
  | { readonly kind: 'missing' }
  | { readonly kind: 'damaged'; readonly detail: string };

// Erasure deletes an event's attachments, so an erased one reads as missing.
export type AttachmentRead =
  | { readonly kind: 'present'; readonly bytes: Uint8Array }
  | { readonly kind: 'missing' }
  | { readonly kind: 'damaged'; readonly detail: string };

// An event as a projection sees it: the envelope with its payload opened.
export interface ProjectedEvent extends EventEnvelope {
  readonly data: JsonObject;
}

// A projection over a feature's own tables. It sees each appended event of the kinds it lists, in
// the appending transaction, and gives the same rows live as in a rebuild. forget leaves what apply
// then forget would leave at the event's place in seq order.
export interface Projection<Tables extends { readonly [K in keyof Tables]: object }> {
  readonly name: string;

  // A whole number. Raise it whenever apply, the kinds or the projection's tables change, to force a
  // rebuild. An older release refuses a store that a higher version rebuilt.
  readonly version: number;
  readonly kinds: readonly string[];

  // Deletes every row the projection wrote.
  readonly reset: (db: Transaction<Tables>) => Promise<void>;
  readonly apply: (db: Transaction<Tables>, event: ProjectedEvent) => Promise<void>;
  readonly forget: (db: Transaction<Tables>, event: EventEnvelope) => Promise<void>;
}

// One owner's projections with their tables hidden, so owners with different tables share one list.
// Build it with buildOwnedProjections.
export interface OwnedProjections {
  readonly owner: string;
  readonly projections: readonly BoundProjection[];
}

// A projection bound to its owner's tables.
export interface BoundProjection {
  readonly owner: string;
  readonly name: string;
  readonly version: number;
  readonly kinds: readonly string[];

  // The way of later forgets lies through its rows, so a fault in its forget fails the erase.
  readonly mustForget: boolean;
  readonly reset: (tx: WriteTransaction) => Promise<void>;
  readonly apply: (tx: WriteTransaction, event: ProjectedEvent) => Promise<void>;
  readonly forget: (tx: WriteTransaction, event: EventEnvelope) => Promise<void>;
}

// A memory projection that threw, which gets no later event until a restart replays it.
export interface StoppedProjection {
  readonly name: string;
  readonly reason: string;
}

// A projection that skipped an event, until a start rebuilds it whole. A table projection's name
// starts with its owner's.
export interface MarkedProjection {
  readonly name: string;
  readonly reason: string;
}

// Lives only in memory, so it may hold opened text. The log replays it once at start, then feeds it
// each committed event of its kinds, in commit order. It never sees a rolled-back event.
export interface MemoryProjection {
  readonly name: string;
  readonly kinds: readonly string[];
  readonly apply: (event: ProjectedEvent) => void;

  // After an erasure commits, and for each erased event during the replay.
  readonly forget: (event: EventEnvelope) => void;

  // Drops everything it holds, once it can no longer forget. Must not throw.
  readonly clear: () => void;
}

// Wraps each event's data key under a root key the host holds. Every call is synchronous, so
// sealing never awaits anything but the log's own queries.
export interface KeyRing {
  // Seals and opens a fixed value, so the log can tell whether this is the root key it was made with.
  readonly check: { seal: () => Uint8Array; matches: (sealed: Uint8Array) => boolean };
  wrap: (keyID: string, key: Uint8Array) => Uint8Array;
  unwrap: (keyID: string, wrapped: Uint8Array) => Uint8Array;

  // A keyed digest of the value for one purpose, such as a feature name, so a stored digest of
  // user text can't be matched against guesses without the root key. Always 32 bytes.
  fingerprint: (purpose: string, value: Uint8Array) => Uint8Array;
}

// subject alone names its events and those that copy it. With eventIDs, it names only those events,
// erased on account of the subject.
export type EraseTarget =
  | { readonly eventID: string }
  | { readonly subject: SubjectRef; readonly eventIDs?: readonly string[] };

export interface Eraser {
  readonly actorID: string;
  readonly atMs: number;

  // 'forget' when left out. A forget also covers events whose words were dropped or expired.
  readonly why?: WhyErased;
}

export interface TracedEvent {
  readonly eventID: string;
  readonly kind: string;
  readonly subject: SubjectRef;
}

// What a forget of a subject reaches by recorded links.
export interface CopyTrace {
  // In seq order, those whose words are already gone among them.
  readonly events: readonly TracedEvent[];

  // The subject given, and each whose every event is reached or already erased.
  readonly subjects: readonly SubjectRef[];

  // Those of the subjects that no quote led to. A subject that only quotes the item is no copy of it,
  // such as a code run that read a file.
  readonly copied: readonly SubjectRef[];
}

export interface EraseResult {
  readonly erasedEventIDs: readonly string[];

  // Each erased event's subject type once, a copy's among them.
  readonly erasedSubjectTypes: readonly string[];

  // The clear fields of an erased event no longer opened, so an event that quotes or copies it may
  // be left.
  readonly mayLeaveQuotes?: true;
}

export interface EraseQuotesResult extends EraseResult {
  // The quoting events left as they were, because they are damaged or their erase threw.
  readonly leftEventIDs: readonly string[];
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

// How the versions the log recorded stand against the installed projections. changed: a sync would
// rebuild a projection that another version built. newer: a later release built one.
export type ProjectionVersions =
  | { readonly kind: 'same' }
  | { readonly kind: 'changed' }
  | {
      readonly kind: 'newer';
      readonly owner: string;
      readonly name: string;
      readonly recorded: number;
      readonly installed: number;
    };

export interface MemoryReplay {
  readonly events: number;
}

// Where the log takes the random IDs it mints itself: data key IDs and each erasure record's event ID.
export interface IDSource {
  readonly uuid: () => string;
}

export interface EventLog {
  // Reports whether this key ring is the one the log was bound to. Every write refuses unless it
  // reports matched.
  checkKeyRing: (tx: ReadTransaction) => Promise<KeyRingCheck>;

  // Records this key ring's check value, once, when the log is created.
  bindKeyRing: (
    tx: WriteTransaction,
  ) => Promise<{ readonly kind: 'bound' } | { readonly kind: 'already-bound' }>;

  // Runs the table projections that list the kind in tx, and feeds the memory projections after tx
  // commits. Throws on a malformed draft or a kind no projection lists, writing nothing.
  append: (tx: WriteTransaction, draft: AppendDraft) => Promise<EventEnvelope>;

  // Destroys the content and key of each matching event, and of each that copies a matching subject,
  // damaged ones too, and appends one events.erased when it erased any. Only an erase for expiry
  // throws when a projection's forget does. Call the store's scrub after tx commits.
  erase: (tx: WriteTransaction, target: EraseTarget, by: Eraser) => Promise<EraseResult>;

  // Erases the words of the subject's own events, and leaves a damaged one and every copy.
  dropWords: (
    tx: WriteTransaction,
    subject: SubjectRef,
    by: Omit<Eraser, 'why'>,
  ) => Promise<EraseResult>;

  // The subject's events, each copy of the subject, the imported history they were copied from or to,
  // and what quotes any of those. It never goes on to a copy of a copy.
  traceCopies: (tx: ReadTransaction, subject: SubjectRef) => Promise<CopyTrace>;

  // What quotes the subject, then what quotes each subject all of whose events do.
  traceQuotes: (tx: ReadTransaction, subject: SubjectRef) => Promise<CopyTrace>;

  // The seq of the log's record of the last forget, or 0 when nothing was ever forgotten.
  readLastForgetSeq: (tx: ReadTransaction) => Promise<number>;

  // Whether each named table projection of the owner holds every event of its kinds. false from the
  // write in which one skipped an event, until a start rebuilds it whole. Throws for a name that the
  // owner has no projection of.
  readIsWhole: (tx: ReadTransaction, owner: string, names: readonly string[]) => Promise<boolean>;

  // Marks as forgotten each event whose key is gone, as in an old copy joined with newer keys, and
  // drops each key no event uses. Returns how many it erased.
  eraseKeyless: (tx: WriteTransaction, by: Omit<Eraser, 'why'>) => Promise<number>;
  read: (tx: ReadTransaction, query: EventQuery) => Promise<readonly EventEnvelope[]>;
  readEnvelope: (tx: ReadTransaction, eventID: string) => Promise<EventEnvelope | null>;

  // Each event's envelope, under its event ID, with no entry for an ID the log doesn't hold. Throws
  // when any of the records is damaged.
  readEnvelopes: (
    tx: ReadTransaction,
    eventIDs: readonly string[],
  ) => Promise<ReadonlyMap<string, EventEnvelope>>;
  readPayload: (tx: ReadTransaction, eventID: string) => Promise<PayloadRead>;

  // What readPayload gives for each ID, under that ID, in a few statements for the whole batch.
  readPayloads: (
    tx: ReadTransaction,
    eventIDs: readonly string[],
  ) => Promise<ReadonlyMap<string, PayloadRead>>;
  readAttachment: (tx: ReadTransaction, attachmentID: string) => Promise<AttachmentRead>;

  // True when the subject has events, every one is erased, and not all were dropped. With afterSeq,
  // true only when one of them was erased after that seq, so it still had words then.
  readIsErased: (tx: ReadTransaction, subject: SubjectRef, afterSeq?: number) => Promise<boolean>;

  // The seq of the newest event, erased events and the log's own records included, or 0 when the
  // log is empty.
  readHeadSeq: (tx: ReadTransaction) => Promise<number>;

  // Whether the log holds the subject, so a caller can refuse an ID that names nothing. Opens no
  // payload.
  readSubjectState: (tx: ReadTransaction, subject: SubjectRef) => Promise<SubjectState>;

  // Whether any event is about the subject, copies it or quotes it, also one whose words are gone.
  // Opens no payload.
  probeHeld: (tx: ReadTransaction, subject: SubjectRef) => Promise<boolean>;

  // The subject's own events not yet erased, in seq order. Opens none, so it lists a damaged one too.
  readPresent: (tx: ReadTransaction, subject: SubjectRef) => Promise<readonly string[]>;

  // The events not yet erased that record a copy of the subject, in seq order.
  readCopies: (tx: ReadTransaction, subject: SubjectRef) => Promise<readonly string[]>;

  // The events not yet erased that quote the subject, in seq order.
  readQuotes: (tx: ReadTransaction, subject: SubjectRef) => Promise<readonly string[]>;

  // Erases each event that quotes the subject, then each that quotes the subject of an event erased
  // this way, once that subject has no event left with words of its own, as a thread has. Skips a
  // damaged event, and one whose erase throws while the store works.
  eraseQuotes: (
    tx: WriteTransaction,
    subject: SubjectRef,
    by: Eraser,
  ) => Promise<EraseQuotesResult>;

  // The subject a short ID names, or null when none does or the subject is erased.
  resolveShortID: (tx: ReadTransaction, shortID: string) => Promise<SubjectRef | null>;

  // Whether any subject holds the short ID, an erased one too, so a new subject never takes it.
  probeShortIDTaken: (tx: ReadTransaction, shortID: string) => Promise<boolean>;

  // The short ID that names the subject, or null when it has none.
  readShortID: (tx: ReadTransaction, subject: SubjectRef) => Promise<string | null>;

  // Compares the recorded version of each installed projection, before a sync changes any. One that
  // was never recorded counts as the same, because no release built rows for it.
  readProjectionVersions: (tx: ReadTransaction) => Promise<ProjectionVersions>;

  // Resets and replays, in one savepoint each, every table projection whose recorded version is
  // missing or differs, and records its version. One that is only marked also skips each event it
  // can't open, read or forget, and stays marked while it skips any.
  syncProjections: (tx: WriteTransaction) => Promise<ProjectionSync>;

  // Loads every memory projection from the log, once, after tx commits. Run it at start in a
  // transaction of its own, before any action, so no committed event is missed or seen twice.
  replayInMemory: (tx: WriteTransaction) => Promise<MemoryReplay>;

  // Bytes derived from one event, such as search vectors, sealed under its key and erased with it.
  // The kernel hands each feature these, scoped to its own events, as its transactions' derived.
  derived: {
    readonly put: (tx: WriteTransaction, draft: DerivedDraft) => Promise<DerivedWrite>;
    readonly read: (tx: ReadTransaction, eventID: string, name: string) => Promise<DerivedRead>;
  };
}

export interface DerivedDraft {
  readonly eventID: string;
  readonly name: string;
  readonly producer: string;
  readonly bytes: Uint8Array;
}

export type DerivedWrite = 'stored' | 'source-erased' | 'source-missing';

// A cache: 'unreadable' means derive it again, never that the source is damaged.
export type DerivedRead =
  | { readonly kind: 'present'; readonly producer: string; readonly bytes: Uint8Array }
  | { readonly kind: 'missing' }
  | { readonly kind: 'unreadable' };

// A cache of bytes derived from one event, in the transaction that holds it. nixie may drop them at
// any time and an import never copies them, so a reader derives them again when they're absent.
export interface DerivedAttachments {
  // Stores bytes reproducible from one committed event, replacing any under the same name. Checks
  // the source in the same transaction, so a write racing an erasure stores nothing.
  readonly put: (draft: DerivedDraft) => Promise<DerivedWrite>;
  readonly read: (eventID: string, name: string) => Promise<DerivedRead>;
}

// The log's own tables. Every table is STRICT, so a column holds only its declared type.
export interface EventsTables {
  events_log: {
    seq: Generated<number>;
    event_id: string;
    at_ms: number;
    actor_id: string;
    kind: string;
    subject_type: string;
    subject_id: string;
    clear: string;
    origin: 'native' | 'imported';
    key_id: string | null;
    payload: Uint8Array | null;
    erased: number;
    erased_at_ms: number | null;
    erased_why: WhyErased | null;
    attachment_count: number;
  };
  events_keys: { key_id: string; wrapped: Uint8Array };
  events_key_check: { id: number; sealed: Uint8Array };
  events_references: {
    event_id: string;
    position: number;
    role: string;
    target_type: string;
    target_id: string;
  };
  events_attachments: {
    attachment_id: string;
    event_id: string;
    position: number;
    size_bytes: number;
    content: Uint8Array;
  };
  events_derived: { event_id: string; name: string; producer: string; content: Uint8Array };
  events_short_ids: { short_id: string; subject_type: string; subject_id: string };
  events_last_forget: { id: number; seq: number };
  events_projections: {
    owner: string;
    name: string;
    version: string;
    kinds: string;
    stale: number;
  };
}

import type { Feature, Operation } from '@heynixie/core';

export type MemorySubject = 'owner' | 'shared' | 'self';

export type MemoryState = 'active' | 'retired' | 'forgotten';

// owner: the owner wrote it. untrusted: any other actor wrote it.
export type Provenance = 'owner' | 'untrusted';

export type MemoryEventKind =
  | 'memory.remembered'
  | 'memory.edited'
  | 'memory.retired'
  | 'memory.restored'
  | 'memory.pinned'
  | 'memory.quoted';

// A query and a stored text may encode differently.
export type EncodeKind = 'query' | 'document';

export interface Encoder {
  readonly encode: (texts: readonly string[], kind: EncodeKind) => Promise<readonly Float32Array[]>;

  // An encoder that reads only the start of a long text splits a stored text into chunks it reads
  // whole. The index keeps a vector per chunk and scores an item by its best chunk.
  readonly splitText?: (text: string) => readonly string[];
}

export interface KeywordMatch {
  readonly key: string;
  readonly score: number;
}

export interface KeywordQuery {
  readonly limit: number;
  readonly minScore?: number;
  readonly excludedKeys?: readonly string[];
  readonly excludedWords?: readonly string[];
}

// A full-text index held in process memory only, ranked by BM25 with stemming. The distribution
// wires the store adapter's in-memory index.
export interface KeywordIndex {
  readonly set: (key: string, words: readonly string[]) => void;
  readonly remove: (key: string) => void;
  readonly readMatches: (words: readonly string[], query: KeywordQuery) => readonly KeywordMatch[];
}

export interface MemoryOptions {
  readonly keywordIndex: KeywordIndex;

  // Without one, search runs on keywords alone and says so.
  readonly encoder?: Encoder;

  // Names that nearly every item holds, such as the assistant's and the owner's, which a search
  // leaves out of a query.
  readonly excludedWords?: readonly string[];
  readonly pinnedCoreTokens?: number;
}

export interface Labels {
  // one line that says what the item is about
  readonly gist: string;

  // a topic path such as 'home/garden'
  readonly topic: string;

  // phrases that bring the item into a turn whose text matches them
  readonly triggers: readonly string[];
}

export interface ItemContent extends Labels {
  readonly text: string;
  readonly subject: MemorySubject;
  readonly untilMs: number | null;
  readonly eventIDs: readonly string[];
}

interface RememberedPayload extends ItemContent {
  readonly itemID: string;
  readonly isPinned: boolean;

  // The item's first version when an import begins it past 1, because the source removed the
  // versions before it. Absent means 1; a live remember never sets it.
  readonly version?: number;
}

interface EditedPayload extends ItemContent {
  readonly version: number;
}

export type MemoryEvent =
  | { readonly kind: 'memory.remembered'; readonly payload: RememberedPayload }
  | { readonly kind: 'memory.edited'; readonly payload: EditedPayload }
  | { readonly kind: 'memory.retired'; readonly payload: { readonly isLapse: boolean } }
  | { readonly kind: 'memory.restored'; readonly payload: Readonly<Record<string, never>> }
  | { readonly kind: 'memory.pinned'; readonly payload: { readonly isPinned: boolean } }
  | { readonly kind: 'memory.quoted'; readonly payload: { readonly quote: string } };

export interface ItemRow {
  readonly itemID: string;
  readonly shortID: string;
  readonly state: MemoryState;
  readonly version: number;
  readonly contentEventID: string | null;
  readonly subject: MemorySubject | null;
  readonly provenance: Provenance | null;
  readonly isPinned: boolean;
  readonly untilMs: number | null;
  readonly createdAtMs: number;
  readonly editedAtMs: number;
}

// Each refusal names what blocked the call and how to get past it.
type RefusalCode =
  | 'NOT_FOUND'
  | 'STALE_VERSION'
  | 'UNKNOWN_EVENT'
  | 'TEXT_TOO_LONG'
  | 'INVISIBLE_CHARACTER'
  | 'UNTIL_PASSED'
  | 'PINNED_CORE_FULL'
  | 'NOT_ACTIVE'
  | 'NOT_RETIRED';

export interface Refused {
  readonly kind: 'refused';
  readonly code: RefusalCode;
  readonly message: string;
}

interface Written {
  readonly kind: 'written';
  readonly itemID: string;
  readonly shortID: string;
  readonly version: number;
}

export interface RememberInput extends Labels {
  readonly text: string;
  readonly subject: MemorySubject;
  readonly eventIDs: readonly string[];
  readonly untilMs: number | null;
  readonly isPinned: boolean;
}

export interface EditInput {
  readonly item: string;
  readonly version: number;
  readonly text?: string;
  readonly subject?: MemorySubject;
  readonly eventIDs?: readonly string[];
  readonly gist?: string;
  readonly topic?: string;
  readonly triggers?: readonly string[];

  // null clears the end time; absent keeps it
  readonly untilMs?: number | null;
}

export interface ItemVersionInput {
  // an item ID or a short ID
  readonly item: string;
  readonly version: number;
}

export interface PinInput extends ItemVersionInput {
  readonly isPinned: boolean;
}

// keyword: no encoder is wired. hybrid: keywords and meaning, merged by rank.
export type SearchMode = 'keyword' | 'hybrid';

// Some active items have no vector yet, so only their keywords can match.
// rebuilding: some item vectors are still being made. encoder-failed: the encoder failed on this
// query, so the search used keywords alone.
export type SearchFallback = 'rebuilding' | 'encoder-failed';

export interface ItemSearch {
  readonly score?: number;
  readonly similarity?: number;
}

export interface RecallInput {
  readonly query?: string;

  // item IDs or short IDs, returned in the order named
  readonly items?: readonly string[];
  readonly subjects?: readonly MemorySubject[];
  readonly includeRetired: boolean;
  readonly includeHistory: boolean;
  readonly limit: number;
}

export interface ShownSource {
  readonly eventID: string;
  readonly isForgotten: boolean;
}

// A removed version is one the item's source dropped before it reached this install, so nothing
// of it remains to read.
export type HistoryVersion =
  | {
      readonly version: number;
      readonly isRemoved: false;
      readonly atMs: number;
      readonly actorID: string;

      // null once the version's text can no longer be read
      readonly text: string | null;
    }
  | { readonly version: number; readonly isRemoved: true };

export interface RecalledItem extends Labels {
  readonly itemID: string;
  readonly shortID: string;
  readonly version: number;
  readonly state: 'active' | 'retired';
  readonly subject: MemorySubject;
  readonly provenance: Provenance;
  readonly text: string;
  readonly isPinned: boolean;
  readonly untilMs: number | null;
  readonly createdAtMs: number;
  readonly editedAtMs: number;
  readonly sources: readonly ShownSource[];
  readonly search?: ItemSearch;
  readonly history?: readonly HistoryVersion[];
}

export interface RecallOutput {
  readonly kind: 'recalled';
  readonly items: readonly RecalledItem[];

  // the named items that were not found, or are forgotten
  readonly missing: readonly string[];
  readonly searchMode?: SearchMode;
  readonly fallback?: SearchFallback;
}

export interface ContextInput {
  readonly threadID: string;
  readonly text: string;
}

export interface ContextOutput {
  readonly pinned: readonly RecalledItem[];
  readonly triggered: readonly RecalledItem[];
  readonly searchMode: SearchMode;
  readonly fallback?: SearchFallback;
}

// The stored form of an encoded query, or null when there is no encoder or nothing to encode.
export type QueryVector = Int8Array | null;

// What a turn's context searches with: the query vector, or the note that the encoder failed on it.
export interface ContextQuery {
  readonly vector: QueryVector;
  readonly isEncoderFailed: boolean;
}

export type WriteOutput = Written | Refused;

export type MemoryChange = 'remembered' | 'edited' | 'retired' | 'restored' | 'pinned' | 'unpinned';

// available: undo would reverse the change. undone: the owner undid it. changed-since: a later
// change to the item came first, so undo would undo nothing the owner can see.
export type UndoState = 'available' | 'undone' | 'changed-since';

// One change that an actor other than the owner made to memory, which the owner can check and undo.
export interface MemoryNotice {
  // the ID of the event that made the change, which memory.undo takes
  readonly noticeID: string;
  readonly seq: number;
  readonly atMs: number;
  readonly actorID: string;
  readonly itemID: string;
  readonly shortID: string;
  readonly change: MemoryChange;

  // the item's version after the change
  readonly version: number;

  // the item's text at that version, or null once nothing of it can be read
  readonly text: string | null;
  readonly sources: readonly ShownSource[];

  // the item's state now
  readonly state: 'active' | 'retired';
  readonly undo: UndoState;
}

// One change to an item, as memory_changes keeps it.
export interface ChangeRow {
  readonly eventID: string;
  readonly itemID: string;
  readonly seq: number;
  readonly change: MemoryChange;
  readonly version: number;
  readonly atMs: number;
  readonly actorID: string;
  readonly provenance: Provenance | null;
  readonly isNotice: boolean;
  readonly undoesEventID: string | null;
}

export interface NoticesInput {
  readonly limit: number;
}

export interface NoticesOutput {
  readonly kind: 'notices';

  // newest first
  readonly notices: readonly MemoryNotice[];
}

export interface UndoInput {
  readonly notice: string;
}

export type ForgetOutput = { readonly kind: 'forgotten'; readonly itemID: string } | Refused;

export interface MemoryOperations {
  readonly 'memory.remember': Operation<RememberInput, WriteOutput>;
  readonly 'memory.edit': Operation<EditInput, WriteOutput>;
  readonly 'memory.retire': Operation<ItemVersionInput, WriteOutput>;
  readonly 'memory.restore': Operation<ItemVersionInput, WriteOutput>;
  readonly 'memory.pin': Operation<PinInput, WriteOutput>;
  readonly 'memory.forget': Operation<ItemVersionInput, ForgetOutput>;
  readonly 'memory.notices': Operation<NoticesInput, NoticesOutput>;
  readonly 'memory.undo': Operation<UndoInput, WriteOutput>;
  readonly 'memory.recall': Operation<RecallInput, RecallOutput, QueryVector>;
  readonly 'memory.context': Operation<ContextInput, ContextOutput, ContextQuery>;
}

export type Memory = Feature<MemoryOperations>;

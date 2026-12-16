import type { Labels, MemorySubject } from '@heynixie/memory';

// The v1 rows the memory importer reads, as the pinned v1 schema stores them.
export interface V1ItemRow {
  readonly item_id: string;
  readonly short_id: string | null;
  readonly state: string;
  readonly version: number;
  readonly is_pinned: number;
  readonly subject: string | null;
  readonly until: number | null;
}

export interface V1VersionRow {
  readonly item_id: string;
  readonly version: number;
  readonly change: string;
  readonly state: string;
  readonly evidence: string | null;
  readonly intent_evidence: string | null;
  readonly origin: string;
  readonly source: string;
  readonly sequence: number;
  readonly recorded_at: number;
  readonly until: number | null;
  readonly sources: string | null;
}

export interface V1LabelRow {
  readonly item_id: string;
  readonly revision: number;
  readonly version: number;
  readonly sequence: number;
  readonly recorded_at: number;
}

// A memory record whose payload is plain JSON: a pin, or a mark that moves an item's subject.
export interface V1MemoryRecord {
  readonly sequence: number;
  readonly recorded_at: number;
  readonly kind: string;
  readonly payload: string;
}

// What a sealed v1 value opened to. removed: a forget or a purge took it, as v1 meant. unreadable:
// its key is gone or does not open it, which v1 never meant, so the import refuses.
export type Opened<Value> =
  | { readonly kind: 'open'; readonly value: Value }
  | { readonly kind: 'removed' }
  | { readonly kind: 'unreadable' };

export interface VersionText {
  readonly text: string;
  readonly evidenceQuote: string | null;
  readonly intentQuote: string | null;
}

export interface V1KeyRow {
  readonly key_id: string;
  readonly item_id: string;
  readonly kind: string;
  readonly version: number | null;
  readonly sealed_evidence_quote: string | null;
  readonly sealed_intent_quote: string | null;
  readonly from_sequence: number;
  readonly removed_sequence: number | null;
}

// Every v1 row the memory importer reads, before any value opens. Text, labels and quotes stay
// sealed as v1 stored them, as base64.
export interface V1MemoryRows {
  readonly items: readonly V1ItemRow[];
  readonly versions: readonly (V1VersionRow & { readonly sealed: string })[];
  readonly labels: readonly (V1LabelRow & { readonly sealed: string })[];
  readonly records: readonly V1MemoryRecord[];
  readonly keys: readonly V1KeyRow[];
  readonly openProposals: number;

  // the items with an evidence purge v1 has not finished
  readonly purgingItemIDs: ReadonlySet<string>;

  // the key ID of each quoted record, by sequence; null when the record has none
  readonly quotedKeyIDs: ReadonlyMap<number, string | null>;

  // the quoted records a record forget began on, whose quotes v1 blanks
  readonly forgettingSequences: ReadonlySet<number>;
}

// Opens one value sealed under a v1 record key: AES-GCM with a 12-byte IV before the ciphertext, and
// the additional data given. missing: the key is gone from v1's key store, as a forget leaves it.
export type OpenSealed = (
  keyID: string,
  sealed: Uint8Array,
  additionalData: string,
) => Promise<Opened<Uint8Array> | { readonly kind: 'missing' }>;

export interface V1MemorySource {
  readonly items: readonly V1ItemRow[];
  readonly versions: readonly V1VersionRow[];
  readonly labels: readonly V1LabelRow[];
  readonly records: readonly V1MemoryRecord[];

  // proposals v1 has not settled, and evidence purges it has not finished
  readonly openProposals: number;
  readonly openPurges: number;

  // each version's opened text, by '<itemID>/<version>'
  readonly texts: ReadonlyMap<string, Opened<VersionText>>;

  // each memory.labelled record's opened labels, by its sequence
  readonly labelValues: ReadonlyMap<number, Opened<Labels>>;
}

export interface QuoteCopy {
  // the v1 record the quote was taken from
  readonly sequence: number;
  readonly quote: string;
}

export interface ImportedVersion {
  readonly version: number;
  readonly sequence: number;
  readonly atMs: number;
  readonly isByOwner: boolean;
  readonly subject: MemorySubject;
  readonly untilMs: number | null;
  readonly citedSequences: readonly number[];
  readonly quotes: readonly QuoteCopy[];

  // null for a forgotten item
  readonly content: (Labels & { readonly text: string }) | null;
}

// A v1 version whose change retired or restored the item. It also arrives as an edit of the same
// text, so v1's version numbers carry over unchanged.
export interface ImportedStateChange {
  readonly kind: 'retired' | 'restored';
  readonly sequence: number;
  readonly atMs: number;
  readonly isByOwner: boolean;
  readonly isLapse: boolean;
}

export interface ImportedPin {
  readonly sequence: number;
  readonly atMs: number;
  readonly isPinned: boolean;
}

export interface ImportedItem {
  readonly itemID: string;
  readonly shortID: string;
  readonly isForgotten: boolean;
  readonly versions: readonly ImportedVersion[];
  readonly changes: readonly ImportedStateChange[];
  readonly pins: readonly ImportedPin[];
}

export interface Refusal {
  readonly code: string;
  readonly detail: string;
}

export interface MemoryPlan {
  readonly items: readonly ImportedItem[];
  readonly refusals: readonly Refusal[];
}

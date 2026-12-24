import type { MemorySubject } from '@heynixie/memory';
import type { V1Source } from '@heynixie/v1-import/extension';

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
  readonly model: string | null;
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

// What a sealed v1 value opened to. purged: memory's own rows removed its key. forgotten: a v1
// erasure removed it. discarded: v1's routine cleanup. lost: the key is gone with nothing behind it.
export type Opened<Value> =
  | { readonly kind: 'open'; readonly value: Value }
  | { readonly kind: 'purged' }
  | { readonly kind: 'forgotten' }
  | { readonly kind: 'discarded' }
  | { readonly kind: 'lost' }
  | { readonly kind: 'unreadable' };

// Why a version arrives with no content, kept apart in counts and in the staged event.
export type Gone = 'forgotten' | 'purged' | 'discarded' | 'lost';

export interface Labels {
  readonly gist: string;
  readonly topic: string;
  readonly triggers: readonly string[];
}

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

  // the versions a finished purge wrote to keep an item's words, by '<itemID>/<version>'
  readonly bridges: ReadonlySet<string>;

  // the key ID of each quoted record, by sequence; null when the record has none
  readonly quotedKeyIDs: ReadonlyMap<number, string | null>;

  // the quoted records a record forget began on, whose quotes v1 blanks
  readonly forgettingSequences: ReadonlySet<number>;
}

// Opens one value a v1 feature sealed under a v1 record key; the general importer provides it.
export type OpenSealed = V1Source['openSealed'];

export interface V1MemorySource {
  readonly items: readonly V1ItemRow[];
  readonly versions: readonly V1VersionRow[];
  readonly labels: readonly V1LabelRow[];
  readonly records: readonly V1MemoryRecord[];

  // proposals v1 has not settled, and evidence purges it has not finished
  readonly openProposals: number;
  readonly openPurges: number;

  // the versions a purge wrote to keep an item's words, which v1 calls the user's, by
  // '<itemID>/<version>'
  readonly bridges: ReadonlySet<string>;

  // each version's opened text, by '<itemID>/<version>'
  readonly texts: ReadonlyMap<string, Opened<VersionText>>;

  // each memory.labelled record's opened labels, by its sequence
  readonly labelValues: ReadonlyMap<number, Opened<Labels>>;
}

interface QuoteCopy {
  // the v1 record the quote was taken from
  readonly sequence: number;
  readonly quote: string;
}

// Who first wrote the words of a version, and whether they are the user's own.
interface ImportedWords {
  readonly isByOwner: boolean;
  readonly isOwn: boolean;
  readonly model: string | null;
}

export interface ImportedVersion {
  readonly version: number;
  readonly sequence: number;
  readonly atMs: number;

  // who made the change, which is nixie's clock for a lapse
  readonly madeBy: 'owner' | 'assistant' | 'system';
  readonly words: ImportedWords;
  readonly subject: MemorySubject;
  readonly untilMs: number | null;
  readonly citedSequences: readonly number[];
  readonly quotes: readonly QuoteCopy[];

  readonly content:
    | ({ readonly kind: 'present'; readonly text: string } & Labels)
    | { readonly kind: 'gone'; readonly gone: Gone };
}

// A v1 version whose change retired or restored the item.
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

export interface ImportedRetire {
  readonly sequence: number;
  readonly atMs: number;
  readonly isByOwner: boolean;
  readonly isLapse: boolean;
}

// the label revisions a version took its labels from but whose value is gone, by sequence
interface LabelsGone {
  readonly removed: readonly number[];
  readonly discarded: readonly number[];
  readonly lost: readonly number[];
}

export interface ImportedItem {
  readonly itemID: string;
  readonly shortID: string;
  readonly isForgotten: boolean;
  readonly versions: readonly ImportedVersion[];

  // the final state and pin, as v1's item row holds them
  readonly retired: ImportedRetire | null;
  readonly pinned: ImportedPin | null;

  // version rows a finished v1 purge removed, which arrive as the gap before the first version
  readonly skippedVersions: number;

  // the label revisions a version took its labels from, by sequence
  readonly labelSequences: readonly number[];
  readonly labelsGone: LabelsGone;
}

// A live v1 item whose newest version has no text, left out so no older text stands in for it.
export interface InaccessibleItem {
  readonly itemID: string;
  readonly shortID: string;
  readonly version: number;
  readonly gone: Gone;
  readonly versionRows: number;
  readonly labelRows: number;
}

export interface Refusal {
  readonly code: string;
  readonly detail: string;
}

export interface MemoryPlan {
  readonly items: readonly ImportedItem[];
  readonly inaccessible: readonly InaccessibleItem[];
  readonly refusals: readonly Refusal[];
}

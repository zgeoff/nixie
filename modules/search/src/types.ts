import type {
  DerivedAttachments,
  JsonObject,
  MemoryProjection,
  SubjectRef,
} from '@heynixie/events';

// One searchable event kind. Each function picks the texts of an event for its subject's index,
// from its payload and its clear fields. The latest event of a declared kind that gives any text is
// the subject's current source.
export interface SearchDeclaration {
  readonly kind: string;
  readonly keywords?: (payload: JsonObject, clear: JsonObject) => SearchText;
  readonly vectors?: (payload: JsonObject, clear: JsonObject) => SearchText;
}

// Null leaves the index out. A list holds several texts, such as the phrases that each bring a
// memory to mind: each is matched alone, and the subject scores by its best.
export type SearchText = string | readonly string[] | null;

// The declarations of one owner, such as a feature. Every kind must be the owner's own.
export interface SearchOwner {
  readonly owner: string;

  // Set when an owner searches the same events in two ways, such as memory by its text and by its
  // phrases. Each name has an index of its own.
  readonly name?: string;
  readonly declarations: readonly SearchDeclaration[];

  // Indexes and queries every word, such as "before" and "the", so that "book before dawn" never
  // finds "book after dawn". Left out, function words drop from both texts and queries.
  readonly keepsFunctionWords?: true;
}

// The distribution wires one. id names the model and its settings and is known without loading
// it, so start can tell which stored vectors still fit. open loads the runtime, in the background.
export interface Encoder {
  readonly id: string;
  readonly open: (signal: AbortSignal) => Promise<EncoderSession>;
}

export type EncodeKind = 'query' | 'document';

export interface EncoderSession {
  readonly encode: (texts: readonly string[], kind: EncodeKind) => Promise<readonly Float32Array[]>;

  // An encoder that reads only the start of a long text splits a stored text into chunks it reads
  // whole. The index keeps a vector per chunk and scores a subject by its best chunk.
  readonly splitText?: (text: string) => readonly string[];
  readonly close: () => Promise<void>;
}

export interface KeywordMatch {
  readonly key: string;

  // BM25, higher is better.
  readonly score: number;
}

export interface KeywordQuery {
  readonly limit: number;
  readonly minScore?: number;
  readonly excludedKeys?: readonly string[];
  readonly excludedWords?: readonly string[];

  // Matches only a key that holds every query word left after excludedWords. Left out, a key that
  // holds any of them matches.
  readonly isEveryWord?: true;
}

// A full-text index held in process memory only, ranked by BM25 with stemming. The distribution
// wires the store adapter's in-memory index.
export interface KeywordIndex {
  readonly set: (key: string, words: readonly string[]) => void;
  readonly remove: (key: string) => void;
  readonly readMatches: (words: readonly string[], query: KeywordQuery) => readonly KeywordMatch[];
  readonly close: () => void;
}

// detail holds an error's name only, never its message, which may quote a payload; an open's detail
// is the adapter's message, which names the model and never the user's text.
export type SearchFailure =
  | { readonly kind: 'encoder-open'; readonly attempts: number; readonly detail: string }
  | { readonly kind: 'query-encode'; readonly owner: string; readonly detail: string }
  | { readonly kind: 'document-encode'; readonly eventID: string; readonly detail: string }
  | { readonly kind: 'declaration-text'; readonly eventID: string; readonly detail: string };

export interface SearchOptions {
  readonly owners: readonly SearchOwner[];

  // Opens one index per owner, because BM25 weighs a word by how rare it is in its own corpus.
  readonly openKeywordIndex: () => KeywordIndex;

  // Without one, search runs on keywords alone and says so.
  readonly encoder: Encoder | null;

  // Names that nearly every text holds, such as the assistant's and the user's, which a query
  // leaves out.
  readonly excludedWords?: readonly string[];
  readonly report: (failure: SearchFailure) => void;
}

// The part of a feature worker's context that search uses: the feature's own transactions, each
// with its own derived attachments.
export interface WorkContext {
  readonly atMs: number;
  readonly closing: AbortSignal;
  readonly signal: AbortSignal;
  readonly read: <T>(work: (tx: SearchReadTx) => Promise<T>) => Promise<T>;
  readonly write: <T>(work: (tx: SearchWriteTx) => Promise<T>) => Promise<T>;
}

export interface SearchReadTx {
  readonly derived: Pick<DerivedAttachments, 'read'>;
}

export interface SearchWriteTx {
  readonly derived: Pick<DerivedAttachments, 'put'>;
  readonly afterCommit: (hook: () => void) => void;
}

// The service runs it under the name of the feature whose events it encodes.
interface EncodeWorker {
  readonly name: string;
  readonly everyMs: number;

  // Encoding stays inside nixie, so it goes on while all of nixie is paused.
  readonly runsWhileHeld: true;
  readonly work: (context: WorkContext) => Promise<void>;
}

// Plain numbers, so a prepared value stays plain data.
export type QueryVector =
  | { readonly kind: 'vector'; readonly vector: readonly number[] }
  | { readonly kind: 'none'; readonly reason: 'no-text' | 'no-encoder' | 'not-ready' | 'failed' };

export interface SearchRequest {
  readonly text: string;
  readonly query: QueryVector;
  readonly limit: number;

  // The owner's own visibility, such as retired or expired. Applied before the limit. A hidden
  // subject that waits for its vector makes no rebuilding fallback.
  readonly isVisible?: (subject: SubjectRef) => boolean;
  readonly minScore?: number;
  readonly minSimilarity: number;

  // A text matches by its words only when it holds every word of text. A query that keeps no word
  // then matches nothing by words.
  readonly isEveryWord?: true;
}

export interface SearchHit {
  readonly subject: SubjectRef;
  readonly score?: number;
  readonly similarity?: number;
}

export type SearchMode = 'keyword' | 'hybrid';

export type SearchFallback = 'rebuilding' | 'encoder-failed';

export interface SearchResult {
  readonly hits: readonly SearchHit[];
  readonly mode: SearchMode;
  readonly fallback?: SearchFallback;
}

// One owner's view: it finds only subjects of the owner's declared kinds. Hits carry no text.
export interface OwnerSearch {
  // The owner gives it to its in-memory projections.
  readonly feed: MemoryProjection;

  // On its first round it loads the vectors stored for the owner's current sources, without
  // opening the encoder. Each round then encodes a batch outside any transaction, and stores it in
  // one short write.
  readonly encodeWorker: EncodeWorker;

  // Never waits for the encoder to load.
  readonly encodeQuery: (text: string) => Promise<QueryVector>;
  readonly readHits: (request: SearchRequest) => SearchResult;
}

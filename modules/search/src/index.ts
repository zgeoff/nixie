export { ENCODE_EVERY_MS } from './constants.ts';
export { createSearch } from './create-search.ts';
export type { Search } from './create-search.ts';

export type {
  EncodeKind,
  Encoder,
  EncoderSession,
  SearchRequest,
  SearchResult,
  SearchText,
  KeywordIndex,
  KeywordMatch,
  KeywordQuery,
  OwnerSearch,
  EncodeWorker,
  WorkContext,
  QueryVector,
  SearchDeclaration,
  SearchFailure,
  SearchFallback,
  SearchHit,
  SearchMode,
  SearchOptions,
  SearchOwner,
  SearchReadTx,
  SearchWriteTx,
} from './types.ts';

export { search } from './service/search.ts';
export { searchable } from './service/searchable.ts';
export type { Searchable, SearchableOptions } from './service/searchable.ts';

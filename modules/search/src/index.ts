export { ENCODE_EVERY_MS } from './constants.ts';
export { search } from './service/search.ts';
export type { SearchService, SearchServiceOptions } from './service/create-search-service.ts';
export type { SearchQueries, SearchUse, SearchUseOptions } from './service/create-search-use.ts';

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
  QueryVector,
  SearchDeclaration,
  SearchFailure,
  SearchFallback,
  SearchHit,
  SearchMode,
  SearchReadTx,
  SearchWriteTx,
} from './types.ts';

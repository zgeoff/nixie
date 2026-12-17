import { createSearch } from '@heynixie/search';
import type { Encoder, Search, SearchFailure, SearchOwner } from '@heynixie/search';
import { openKeywordIndex } from '@heynixie/store-sqlite';

export interface NixieSearchOptions {
  // Each feature that opts in, with the kinds it declares.
  readonly owners: readonly SearchOwner[];

  // Null for install and import, and when no model folder is set: search then runs on keywords.
  readonly encoder: Encoder | null;
  readonly excludedWords?: readonly string[];
  readonly report: (failure: SearchFailure) => void;
}

// The one search of a host, on the store's in-memory keyword index. Build it before the features
// that opt in, and give each its search.for(owner) to feed and to run as its own worker. Close it
// after the host stops or fails to start.
export function buildNixieSearch(options: NixieSearchOptions): Search {
  return createSearch({
    owners: options.owners,
    openKeywordIndex,
    encoder: options.encoder,
    report: options.report,
    ...(options.excludedWords === undefined ? {} : { excludedWords: options.excludedWords }),
  });
}

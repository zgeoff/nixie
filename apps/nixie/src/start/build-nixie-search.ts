import { search } from '@heynixie/search';
import type { Encoder, SearchService } from '@heynixie/search';
import { openKeywordIndex } from '@heynixie/store-sqlite';

// The search service of a host, on the store's in-memory keyword index. Search runs on keywords
// alone with no encoder, as install and import need, and when no model folder is set.
export function buildNixieSearch(encoder: Encoder | null): SearchService {
  return search.create({
    openKeywordIndex,
    encoder,
    report: (failure) => {
      console.warn('search', failure);
    },
  });
}

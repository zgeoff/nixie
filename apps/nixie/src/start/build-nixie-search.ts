import { search } from '@heynixie/search';
import type { Encoder, SearchService } from '@heynixie/search';
import { openKeywordIndex } from '@heynixie/store-sqlite';
import { buildExcludedNames } from './build-excluded-names.ts';

// The search service of a host, on the store's in-memory keyword index. Search runs on keywords
// alone with no encoder, as install and import need, and when no model folder is set. A query
// leaves out the owner's name, so a turn that names the owner brings no memory for that alone.
export function buildNixieSearch(encoder: Encoder | null, ownerName: string | null): SearchService {
  return search.create({
    openKeywordIndex,
    encoder,
    excludedWords: buildExcludedNames(ownerName),
    report: (failure) => {
      console.warn('search', failure);
    },
  });
}

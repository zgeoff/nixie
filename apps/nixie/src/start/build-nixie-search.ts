import type { Log } from '@heynixie/kernel';
import { search } from '@heynixie/search';
import type { Encoder, SearchService } from '@heynixie/search';
import { openKeywordIndex } from '@heynixie/store-sqlite';
import { buildExcludedNames } from './build-excluded-names.ts';

// The search service of a host, on the store's in-memory keyword index. Search runs on keywords
// alone with no encoder, as install and import need, and when no model folder is set. A query
// leaves out the owner's name, so a turn that names the owner brings no memory for that alone.
export function buildNixieSearch(
  encoder: Encoder | null,
  ownerName: string | null,
  log: Log,
): SearchService {
  return search.create({
    openKeywordIndex,
    encoder,
    excludedWords: buildExcludedNames(ownerName),
    report: (failure) => {
      const { detail, ...known } = failure;

      // The adapter words why its model did not open, and may quote a path. Any other detail is the
      // error's class.
      const fields = failure.kind === 'encoder-open' ? known : { ...known, error: detail };

      log('search.failed', fields, 'warn');
    },
  });
}

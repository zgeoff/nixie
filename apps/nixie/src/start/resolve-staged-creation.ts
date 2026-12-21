import type { SearchService } from '@heynixie/search';
import { closeUnstartedSearch } from './close-unstarted-search.ts';
import type { HostRefusal } from './types.ts';

// Waits for an installation's creation, then closes the search its staging built, which no stop
// ever closes. A close that throws joins a refusal's detail, and never replaces the creation's
// outcome or its own error.
export async function resolveStagedCreation<
  Result extends { readonly kind: 'created' } | HostRefusal,
>(create: Promise<Result>, readSearch: () => Pick<SearchService, 'close'> | null): Promise<Result> {
  const created = await create.catch(async (error: unknown) => {
    await closeUnstartedSearch(readSearch());

    throw error;
  });

  const closing = await closeUnstartedSearch(readSearch());

  if (created.kind === 'refused') {
    return { ...created, detail: [created.detail, ...closing].join('; ') };
  }

  return created;
}

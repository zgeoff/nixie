import { toErrorFields } from '@heynixie/logger';
import type { SearchService } from '@heynixie/search';

// Closes the search of a host whose stops never ran, and returns what failed to close in the words
// of a refusal's detail, so a close that throws never replaces the outcome in hand.
export async function closeUnstartedSearch(
  search: Pick<SearchService, 'close'> | null,
): Promise<readonly string[]> {
  try {
    await search?.close();

    return [];
  } catch (error) {
    return [`search failed to close: ${toErrorFields(error).error}`];
  }
}

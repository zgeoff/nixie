import type { QueryClient, QueryFilters, QueryKey } from '@tanstack/react-query';

// Whether no read the page watches under the key shows an old state, because its last try failed or
// waits for the browser to be online after an earlier one worked. A read that never worked shows
// nothing old.
export function isReadCurrent(
  queryClient: QueryClient,
  queryKey: QueryKey,
  filters: Pick<QueryFilters, 'predicate'> = {},
): boolean {
  return queryClient
    .getQueryCache()
    .findAll({ queryKey, type: 'active', ...filters })
    .every(
      (query) =>
        query.state.data === undefined ||
        (query.state.status !== 'error' && query.state.fetchStatus !== 'paused'),
    );
}

import type { QueryClient, QueryKey } from '@tanstack/react-query';

// Whether no read the page watches under the key shows an old state, because its last try failed
// after an earlier one worked. A read that never worked shows nothing old.
export function isReadCurrent(queryClient: QueryClient, queryKey: QueryKey): boolean {
  return queryClient
    .getQueryCache()
    .findAll({ queryKey, type: 'active' })
    .every((query) => query.state.status !== 'error' || query.state.data === undefined);
}

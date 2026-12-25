import type { QueryClient, QueryKey } from '@tanstack/react-query';

// Removes each read under the key that nothing on the page shows, and cancels one in flight. A page you
// left keeps its reads for some minutes, and a change reads only what is on the page again, so a later
// visit would show what they still hold.
export function dropLeftReads(queryClient: QueryClient, queryKey: QueryKey): void {
  const cache = queryClient.getQueryCache();

  for (const query of cache.findAll({ queryKey })) {
    if (query.getObserversCount() === 0) {
      cache.remove(query);
    }
  }
}

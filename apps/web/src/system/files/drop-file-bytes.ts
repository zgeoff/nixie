import type { QueryClient } from '@tanstack/react-query';

// A file ID never gets new bytes. Reset cancels pending reads before a late answer can put them back.
export function dropFileBytes(queryClient: QueryClient, fileID: string): void {
  const cache = queryClient.getQueryCache();

  for (const query of cache.findAll({ queryKey: ['file', fileID] })) {
    if (query.getObserversCount() === 0) {
      cache.remove(query);
    } else {
      query.reset();
      query.setData({ kind: 'missing' });
    }
  }
}

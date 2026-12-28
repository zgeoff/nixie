import type { QueryClient } from '@tanstack/react-query';

// A file ID never gets new bytes. Reset cancels pending reads before a late answer can put them back.
export function dropFileBytes(queryClient: QueryClient, fileID: string): void {
  // A question can still hold the file's old name and point while its drawing refreshes.
  queryClient.setQueryData(['erased-file', fileID], true);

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

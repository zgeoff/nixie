import type { OutputOf } from '@heynixie/contract';
import { useQueryClient } from '@tanstack/react-query';
import { useState, useSyncExternalStore } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';

type FoundMemories = OutputOf<'moments.find-items'>;

interface MemorySearch {
  readonly data: FoundMemories | undefined;
  readonly isPlaceholderData: boolean;
}

// What the last search that answered found, read from where the page keeps its reads. A forget takes
// it out of there, so the words of a forgotten memory go too.
export function useLastMemories(query: string, found: MemorySearch): FoundMemories | undefined {
  const queryClient = useQueryClient();
  const [answered, setAnswered] = useState(query);

  if (found.data !== undefined && !found.isPlaceholderData && answered !== query) {
    setAnswered(query);
  }

  const queryKey = [...buildOperationKey('moments.find-items'), { query: answered }];

  return useSyncExternalStore(
    (onChange) => queryClient.getQueryCache().subscribe(onChange),
    () => queryClient.getQueryData<FoundMemories>(queryKey),
  );
}

import { useQueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { pickRetryingFailure } from './pick-retrying-failure.ts';

// Why the page can't reach nixie now, or null while no read says that it can't.
export function useReachFailure(): 'stopped' | 'unreachable' | null {
  const cache = useQueryClient().getQueryCache();

  return useSyncExternalStore(
    (onChange) => cache.subscribe(onChange),
    () => pickRetryingFailure(cache.getAll().map((query) => query.state)),
  );
}

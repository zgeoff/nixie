import { useQueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { useCatchingUp } from '../live/use-catching-up.ts';
import { useLiveUnavailable } from '../live/use-live-unavailable.ts';
import { pickRetryingFailure } from './pick-retrying-failure.ts';

// Why the page can't reach nixie now, or null when nothing shows that it can't. A page that came back
// to the screen reads only once its stream opens, so there the stream's own failures count too.
export function useReachFailure(): 'stopped' | 'unreachable' | null {
  const cache = useQueryClient().getQueryCache();
  const isCatchingUp = useCatchingUp();
  const isLiveUnavailable = useLiveUnavailable();

  const failure = useSyncExternalStore(
    (onChange) => cache.subscribe(onChange),
    () => pickRetryingFailure(cache.getAll().map((query) => query.state)),
  );

  return failure ?? (isCatchingUp && isLiveUnavailable ? 'unreachable' : null);
}

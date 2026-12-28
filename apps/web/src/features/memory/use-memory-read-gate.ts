import { useIsMutating } from '@tanstack/react-query';
import { MEMORY_FORGET_KEY } from './constants.ts';

interface GatedQuery {
  readonly state: { readonly data: unknown };
}

// Keep the list steady during a bulk forget. The page hides each removed item immediately
// and refreshes its lists once the batch ends.
export function useMemoryReadGate(): (query: GatedQuery) => boolean {
  const forgets = useIsMutating({ mutationKey: MEMORY_FORGET_KEY });

  return (query) => forgets === 0 || query.state.data === undefined;
}

import { useIsMutating } from '@tanstack/react-query';
import { MEMORY_FORGET_KEY } from './constants.ts';

interface GatedQuery {
  readonly state: { readonly data: unknown };
}

// Whether a list of the page may read, for the query's enabled option. nixie keeps what each read
// answers, and a forget erases the item there too, so a list read again after each item of a long
// forget would make every item after it slower. A list with nothing to show yet still reads.
export function useMemoryReadGate(): (query: GatedQuery) => boolean {
  const forgets = useIsMutating({ mutationKey: MEMORY_FORGET_KEY });

  return (query) => forgets === 0 || query.state.data === undefined;
}

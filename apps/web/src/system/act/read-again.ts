import type { QueryClient, QueryFilters, QueryKey } from '@tanstack/react-query';
import { isReadCurrent } from './is-read-current.ts';

// Answers whether the page now shows what nixie holds. A read in flight may hold the state from before
// the change. A read that already has data is replaced by the new one, but a first read with no data
// yet is reused, so it is cancelled first.
export async function readAgain(
  queryClient: QueryClient,
  queryKey: QueryKey,
  filters: Pick<QueryFilters, 'predicate'> = {},
): Promise<boolean> {
  await queryClient.cancelQueries({ queryKey, ...filters });
  await queryClient.invalidateQueries({ queryKey, ...filters });

  return isReadCurrent(queryClient, queryKey, filters);
}

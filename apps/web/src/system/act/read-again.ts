import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { isReadCurrent } from './is-read-current.ts';

// Answers whether the page now shows what nixie holds. A read in flight may hold the state from before
// the change. A read that already has data is replaced by the new one, but a first read with no data
// yet is reused, so it is cancelled first.
export async function readAgain(queryClient: QueryClient, queryKey: QueryKey): Promise<boolean> {
  await queryClient.cancelQueries({ queryKey });
  await queryClient.invalidateQueries({ queryKey });

  return isReadCurrent(queryClient, queryKey);
}

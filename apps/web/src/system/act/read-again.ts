import type { QueryClient, QueryKey } from '@tanstack/react-query';

// A read in flight may hold the state from before the change. A read that already has data is
// replaced by the new one, but a first read with no data yet is reused, so it is cancelled first.
export async function readAgain(queryClient: QueryClient, queryKey: QueryKey): Promise<void> {
  await queryClient.cancelQueries({ queryKey });
  await queryClient.invalidateQueries({ queryKey });
}

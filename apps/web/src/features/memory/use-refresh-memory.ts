import type { OperationName } from '@heynixie/contract';
import { useQueryClient } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { MEMORY_READS } from './constants.ts';

// Reads all that the page shows of memory again, after a change.
export function useRefreshMemory(): () => Promise<unknown> {
  const queryClient = useQueryClient();

  return () =>
    Promise.all(
      MEMORY_READS.map((operation: OperationName) =>
        queryClient.invalidateQueries({ queryKey: buildOperationKey(operation) }),
      ),
    );
}

import { useQueryClient } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { CODING_READS } from './constants.ts';

// Reads again what the pages show of coding. A page calls it after a press of its own, because the
// live updates may be away.
export function useCodingRefresh(): () => Promise<void> {
  const queryClient = useQueryClient();

  return async () => {
    await Promise.all(
      CODING_READS.map((name) =>
        queryClient.invalidateQueries({ queryKey: buildOperationKey(name) }),
      ),
    );
  };
}

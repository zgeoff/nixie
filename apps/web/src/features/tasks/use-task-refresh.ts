import { useQueryClient } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { TASK_READS } from './constants.ts';

// Reads again what the pages show of tasks. A page calls it after a press of its own, because the live
// updates may be away.
export function useTaskRefresh(): () => Promise<void> {
  const queryClient = useQueryClient();

  return async () => {
    await Promise.all(
      [...TASK_READS, 'kernel.questions' as const, 'kernel.activity' as const].map((name) =>
        queryClient.invalidateQueries({ queryKey: buildOperationKey(name) }),
      ),
    );
  };
}

import { useQueryClient } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';

// Reads again what the page shows, after a press of its own.
export function useGoogleRefresh(): () => Promise<void> {
  const queryClient = useQueryClient();

  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: buildOperationKey('google.read-setup') }),
      queryClient.invalidateQueries({ queryKey: buildOperationKey('google.list-accounts') }),
    ]);
  };
}

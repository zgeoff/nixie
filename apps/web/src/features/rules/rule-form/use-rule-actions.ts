import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../../../system/act/build-operation-query.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';

export function useRuleActions() {
  const nixie = useNixieClient();
  const query = useQuery(buildOperationQuery(nixie, 'rules.list-effects', {}));
  const isLoading = query.isPending || query.fetchStatus !== 'idle';

  return {
    current: query.isSuccess && !isLoading ? query.data : undefined,
    isLoading,
    error: isLoading ? null : query.error,
    refetch: query.refetch,
  };
}

import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../../../system/act/build-operation-query.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';

export function useRuleActions() {
  const nixie = useNixieClient();
  const query = useQuery(buildOperationQuery(nixie, 'rules.list-effects', {}));

  return {
    current: query.data,
    isLoading: query.data === undefined && (query.isPending || query.isFetching),
    read: query,
  };
}

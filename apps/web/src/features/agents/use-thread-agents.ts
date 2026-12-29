import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

export function useThreadAgents() {
  const nixie = useNixieClient();

  return useQuery(buildOperationQuery(nixie, 'agents.list', {})).data?.agents ?? [];
}

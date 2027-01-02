import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

export function useThreadAgents() {
  const nixie = useNixieClient();
  const query = useQuery(buildOperationQuery(nixie, 'agents.list', {}));

  return {
    agents: query.data?.agents,
    defaultAgentID: query.data?.defaultAgentID,
    isError: query.isError,
    refetch: () => void query.refetch(),
  };
}

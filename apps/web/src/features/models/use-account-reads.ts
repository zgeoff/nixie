import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { pickReadInterval } from './pick-read-interval.ts';

export function useAccountReads() {
  const nixie = useNixieClient();

  return useQuery({
    ...buildOperationQuery(nixie, 'models.read', {}),
    refetchInterval: (query) => pickReadInterval(query.state),
  });
}

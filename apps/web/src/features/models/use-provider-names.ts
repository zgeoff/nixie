import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

// The name of each model provider by its ID, which is empty until the read answers.
export function useProviderNames(): ReadonlyMap<string, string> {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'models.read', {}));

  return new Map(read.data?.providers.map((provider) => [provider.id, provider.name]));
}

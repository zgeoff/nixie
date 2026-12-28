import { useQuery } from '@tanstack/react-query';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import type { ModelChoice } from '../../system/modules/types.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

// The models of each provider that is connected now.
export function useConnectedModelChoices(): readonly ModelChoice[] {
  const nixie = useNixieClient();
  const models = useQuery(buildOperationQuery(nixie, 'models.read', {}));

  return (models.data?.providers ?? [])
    .filter((provider) => provider.state === 'connected')
    .flatMap((provider) =>
      provider.models.map((model) => ({
        provider: provider.id,
        model: model.id,
        name: `${model.name} (${provider.name})`,
      })),
    );
}

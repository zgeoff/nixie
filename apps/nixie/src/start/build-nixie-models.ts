import type { ProviderProfile } from '@heynixie/model-provider';
import { createModels } from '@heynixie/models';
import type { ModelsOptions, RequestCopies } from '@heynixie/models';
import { listShippedProviders } from './list-shipped-providers.ts';

// The models feature over every provider nixie ships with, then the deployment's own.
export function buildNixieModels(
  deployment: Partial<ModelsOptions<ProviderProfile>> | null,
  copies: RequestCopies | null,
  warnDays: number | undefined,
) {
  const first = deployment?.first;

  return createModels<ProviderProfile>({
    providers: [...listShippedProviders(), ...(deployment?.providers ?? [])],
    ...(first === undefined ? {} : { first }),
    ...(copies === null ? {} : { copies }),
    ...(warnDays === undefined ? {} : { warnDays }),
  });
}

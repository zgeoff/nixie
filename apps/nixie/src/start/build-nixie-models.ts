import type { ProviderProfile } from '@heynixie/model-provider';
import { createModels } from '@heynixie/models';
import type { ModelsOptions, RequestCopies } from '@heynixie/models';
import { listShippedProviders } from './list-shipped-providers.ts';

// The models feature over the five shipped providers and any test fixtures.
export function buildNixieModels(
  model: Partial<ModelsOptions<ProviderProfile>> | null,
  copies: RequestCopies | null,
  warnDays: number | undefined,
) {
  const first = model?.first;
  const requestCopies = copies ?? model?.copies;
  const keyWarnDays = warnDays ?? model?.warnDays;

  return createModels<ProviderProfile>({
    providers: [...listShippedProviders(), ...(model?.providers ?? [])],
    ...(first === undefined ? {} : { first }),
    ...(requestCopies === undefined ? {} : { copies: requestCopies }),
    ...(keyWarnDays === undefined ? {} : { warnDays: keyWarnDays }),
  });
}

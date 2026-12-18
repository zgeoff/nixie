import { makeUsagePricer, parseModelPrices, parseProviderProfile } from '@heynixie/model-provider';
import type { ModelPrices, ProviderProfile } from '@heynixie/model-provider';
import { models } from '@heynixie/models';
import type { PlanLogin } from '@heynixie/models';

// The models feature on the provider's profile and price shapes. The bootstrap is the deployment's
// one credential binding, or null when it sets none.
export function buildNixieModels(
  bootstrap: { readonly profile: ProviderProfile; readonly contextWindow: number } | null,
  plan: PlanLogin | null = null,
) {
  return models<ProviderProfile, ModelPrices>({
    bootstrap,
    ...(plan === null ? {} : { plan }),
    parseProfile: (input) => {
      const parsed = parseProviderProfile(input);

      return parsed.kind === 'valid' ? { kind: 'valid', value: parsed.profile } : parsed;
    },
    parsePrices: (input) => {
      const parsed = parseModelPrices(input);

      return parsed.kind === 'valid' ? { kind: 'valid', value: parsed.prices } : parsed;
    },
    makePricer: (profile, prices) => makeUsagePricer(profile, prices),
  });
}

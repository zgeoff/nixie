import { buildProvider } from '../providers/build-provider.ts';
import type { ModelSource } from '../providers/types.ts';
import type { Effort, ModelPrices, ProviderProfile } from '../types.ts';

interface TestProviderOptions {
  readonly id?: string;
  readonly name?: string;
  readonly profile: ProviderProfile;
  readonly contextWindow: number;
  readonly prices?: ModelPrices;
}

const EFFORTS = ['medium', 'low', 'high', 'xhigh', 'max'] as const satisfies readonly Effort[];

export function createTestProvider(
  options: TestProviderOptions,
): ModelSource<{ readonly kind: 'none' }> {
  const profile = options.profile;

  const provider = buildProvider<{ readonly kind: 'none' }>({
    id: options.id ?? 'home',
    name: options.name ?? 'Test model',
    connect: { kind: 'none' },
    models: [
      {
        id: profile.model,
        name: profile.model,
        contextWindow: options.contextWindow,
        efforts: [profile.effort, ...EFFORTS.filter((effort) => effort !== profile.effort)],
        rates: options.prices ?? null,
      },
    ],
    route: { api: profile.api, baseURL: profile.baseURL, credential: profile.credential },
    pricesFrom: '2027-03-01',
  });

  // The provider package lists no test model, so the guest is told how much this one holds.
  return {
    ...provider,
    buildProfile: (choice, added) => ({
      ...provider.buildProfile(choice, added),
      unlisted: { contextWindow: added?.contextWindow ?? options.contextWindow },
    }),
  };
}

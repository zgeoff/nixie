import type { FeatureID } from '@heynixie/contract';
import { serverProviders } from './server-providers';
import type { FeatureProvider, ServerProviders } from './types';

export function collectProviders(
  enabled: readonly FeatureID[],
  providers: ServerProviders = serverProviders,
): readonly FeatureProvider[] {
  const selected = new Set<string>(enabled);

  return Object.entries(providers)
    .filter((entry) => entry[0] === 'always' || selected.has(entry[0]))
    .map((entry) => entry[1]);
}

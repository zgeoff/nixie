import type { FeatureID } from '@heynixie/contract';
import type { DeploymentConfig } from '../deployment/deployment-config-schema';
import { serverProviders } from './server-providers';
import type { Contribution, ServerProviders } from './types';

export function collectContributions(
  enabled: readonly FeatureID[],
  config: DeploymentConfig,
  providers: ServerProviders = serverProviders,
): readonly Contribution[] {
  const selected = new Set<string>(enabled);

  return Object.entries(providers).flatMap((entry) =>
    entry[0] === 'always' || selected.has(entry[0]) ? entry[1].provide(config) : [],
  );
}

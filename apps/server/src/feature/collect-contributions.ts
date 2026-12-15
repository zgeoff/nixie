import type { FeatureID } from '@heynixie/contract';
import type { DeploymentConfig } from '../deployment/deployment-config-schema';
import { serverProviders } from './server-providers';
import type { Contribution, ReadContributions, ServerProviders } from './types';

export function collectContributions(
  enabled: readonly FeatureID[],
  config: DeploymentConfig,
  read: ReadContributions,
  providers: ServerProviders = serverProviders,
): readonly Contribution[] {
  const selected = new Set<string>(enabled);

  const contributions: Contribution[] = [];

  for (const [name, provider] of Object.entries(providers)) {
    if (name === 'always' || selected.has(name)) {
      contributions.push(...provider.provide(config), ...(provider.connect?.(read) ?? []));
    }
  }

  return contributions;
}

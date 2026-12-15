import type { FeatureID } from '@heynixie/contract';
import type { DeploymentConfig } from '../deployment/deployment-config-schema';
import { PartNotStartedError } from '../part/part-not-started-error';
import type { CorePartValues } from '../part/server-part-values';
import type { PartReader } from '../types';
import { serverFeatures } from './server-features';
import type { Contribution, FeatureProvider } from './types';

export function collectContributions(
  enabled: readonly FeatureID[],
  config: DeploymentConfig,
  providers: readonly FeatureProvider[] = serverFeatures,
  get: PartReader<CorePartValues>['get'] = (name) => {
    throw new PartNotStartedError(name);
  },
): readonly Contribution[] {
  return providers.flatMap((provider) =>
    provider.id === 'always' || enabled.includes(provider.id) ? provider.provide(config, get) : [],
  );
}

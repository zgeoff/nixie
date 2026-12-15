import type { FeatureID } from '@heynixie/contract';
import type { DeploymentConfig } from '../deployment/deployment-config-schema';
import type { Contribution } from './create-slot';

export type { Contribution } from './create-slot';

export type ReadContributions = () => readonly Contribution[];

export interface FeatureProvider {
  readonly provide: (config: DeploymentConfig) => readonly Contribution[];
  readonly connect?: (read: ReadContributions) => readonly Contribution[];
}

type ProviderID = 'voice' | 'google' | 'devices' | 'always' | 'vault' | 'wallet' | 'mail' | 'phone';

export type ServerProviders = Readonly<
  Pick<Record<FeatureID | 'always', FeatureProvider>, ProviderID>
>;

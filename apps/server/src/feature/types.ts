import type { FeatureID } from '@heynixie/contract';
import type { DeploymentConfig } from '../deployment/deployment-config-schema';
import type { ServerPartValues } from '../part/server-part-values';
import type { AnyPartDeclaration } from '../types';
import type { Contribution } from './create-slot';
import type { serverFeatures } from './server-features';

export type { Contribution } from './create-slot';

export interface StaticFeature {
  readonly id: FeatureID | 'always';
  readonly provide: (config: DeploymentConfig) => readonly Contribution[];
}

export type RuntimeFeature = Extract<(typeof serverFeatures)[number], { part: unknown }>;

export type FeatureProvider = StaticFeature | RuntimeFeature;

export interface ServerAssembly {
  readonly features: readonly (typeof serverFeatures)[number][];
  readonly providers: readonly AnyPartDeclaration<ServerPartValues>[];
}

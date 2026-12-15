import type { FeatureID } from '@heynixie/contract';
import type { Projection } from '@heynixie/log/records';
import type { DeploymentConfig } from '../deployment/deployment-config-schema';
import type { CorePartValues } from '../part/server-part-values';
import type { PartReader } from '../types';
import type { Publication } from './create-slot';
import type { Contribution } from './types';

type ProvideFor<Need extends keyof CorePartValues> = (
  config: DeploymentConfig,
  get: PartReader<Pick<CorePartValues, Need>>['get'],
) => readonly Contribution[];

interface Feature<
  ID extends FeatureID,
  Need extends keyof CorePartValues,
  Runtime,
  Late extends Need = never,
  Provide extends ProvideFor<Late> = ProvideFor<Late>,
> {
  readonly id: ID;
  readonly history: { readonly projections: readonly Projection[] };
  readonly provide: Provide;
  readonly uses?: readonly Late[];
  readonly needs: readonly Need[];
  readonly start: (parts: Pick<PartReader<Pick<CorePartValues, Need>>, 'get'>) => Promise<Runtime>;
  readonly publish: readonly Publication<Runtime>[];
}

export function defineFeature<
  ID extends FeatureID,
  Need extends keyof CorePartValues,
  Runtime,
  Late extends Need = never,
  Provide extends ProvideFor<Late> = ProvideFor<Late>,
>(feature: Feature<ID, Need, Runtime, Late, Provide>) {
  return {
    id: feature.id,
    provide: feature.provide,
    services: [] as const,
    uses: feature.uses ?? [],
    history: feature.history,
    part: {
      name: feature.id,
      feature: feature.id,
      needs: feature.needs,
      start: feature.start,
    },
    publications: feature.publish.map((publication) => ({
      slot: publication.slot,
      name: feature.id,
      collect: (findPart: (name: ID) => Runtime | null) => {
        const runtime = findPart(feature.id);

        return runtime === null ? [] : [publication.provide(runtime)];
      },
    })),
  };
}

import type { FeatureID } from '@heynixie/contract';
import type { Projection } from '@heynixie/log/records';
import type { CorePartValues } from '../part/server-part-values';
import type { PartReader } from '../types';
import type { Publication } from './create-slot';
import type { FeatureProvider } from './types';

interface Feature<
  ID extends FeatureID,
  Need extends keyof CorePartValues,
  Runtime,
  Provide extends FeatureProvider['provide'],
> {
  readonly id: ID;
  readonly history: { readonly projections: readonly Projection[] };
  readonly provide: Provide;
  readonly needs: readonly Need[];
  readonly start: (parts: Pick<PartReader<Pick<CorePartValues, Need>>, 'get'>) => Promise<Runtime>;
  readonly publish: readonly Publication<Runtime>[];
}

export function defineFeature<
  ID extends FeatureID,
  Need extends keyof CorePartValues,
  Runtime,
  Provide extends FeatureProvider['provide'],
>(feature: Feature<ID, Need, Runtime, Provide>) {
  return {
    provide: feature.provide,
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

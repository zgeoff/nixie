import type { FeatureID } from '@heynixie/contract';
import type { Projection } from '@heynixie/log/records';
import type { CorePartValues } from '../part/server-part-values';
import type { PartReader } from '../types';
import type { Offer, Slot } from './create-slot';
import type { FeatureProvider, ReadContributions } from './types';

type CoreInput = 'inputs' | 'context';

interface Feature<
  ID extends FeatureID,
  Need extends CoreInput,
  Runtime,
  Provide extends FeatureProvider['provide'],
> {
  readonly id: ID;
  readonly history: { readonly projections: readonly Projection[] };
  readonly provide: Provide;
  readonly connect?: NonNullable<FeatureProvider['connect']>;
  readonly needs: readonly Need[];
  readonly consumes?: readonly Slot[];
  readonly start: (
    parts: Pick<PartReader<Pick<CorePartValues, Need>>, 'get'>,
    read: ReadContributions,
  ) => Promise<Runtime>;
  readonly offers: readonly Offer<Runtime>[];
}

export function defineFeature<
  ID extends FeatureID,
  Need extends CoreInput,
  Runtime,
  Provide extends FeatureProvider['provide'],
>(feature: Feature<ID, Need, Runtime, Provide>) {
  return {
    provide: feature.provide,
    ...(feature.connect === undefined ? {} : { connect: feature.connect }),
    history: feature.history,
    part: {
      name: feature.id,
      feature: feature.id,
      needs: feature.needs,
      consumes: feature.consumes ?? [],
      offers: feature.offers,
      start: feature.start,
    },
  };
}

import type { FeatureID } from '@heynixie/contract';
import type { Projection } from '@heynixie/log/records';
import type { CorePartValues } from '../part/server-part-values';
import type { PartReader } from '../types';
import type { Contribution, FeatureProvider } from './types';

interface Dependency<Name extends FeatureID = FeatureID> {
  readonly part: {
    readonly name: Name;
    readonly start: (...args: never[]) => Promise<unknown>;
  };
}

type Need = keyof CorePartValues | Dependency;

type Inputs<N extends Need> = Pick<CorePartValues, Extract<N, keyof CorePartValues>> & {
  [D in Extract<N, Dependency> as D['part']['name']]: Awaited<ReturnType<D['part']['start']>>;
};

interface Feature<
  ID extends FeatureID,
  N extends Need,
  Runtime,
  Provide extends FeatureProvider['provide'],
> {
  readonly id: ID;
  readonly history: { readonly projections: readonly Projection[] };
  readonly provide: Provide;
  readonly needs: readonly N[];
  readonly requires?: readonly FeatureID[];
  readonly start: (parts: Pick<PartReader<Inputs<N>>, 'get'>) => Promise<Runtime>;
  readonly contribute: (runtime: Runtime) => readonly Contribution[];
}

export function defineFeature<
  ID extends FeatureID,
  N extends Need,
  Runtime,
  Provide extends FeatureProvider['provide'],
>(feature: Feature<ID, N, Runtime, Provide>) {
  const core = feature.needs.filter(
    (need): need is Extract<N, keyof CorePartValues> => typeof need === 'string',
  );

  const dependencies = feature.needs
    .filter((need): need is Extract<N, Dependency> => typeof need !== 'string')
    .map((peer) => getDependencyName<Extract<N, Dependency>['part']['name']>(peer));

  const part = {
    name: feature.id,
    feature: feature.id,
    needs: [...core, ...dependencies],
    requires: [...(feature.requires ?? []), ...dependencies],
    start: feature.start,
  };

  return {
    provide: feature.provide,
    history: feature.history,
    part,
    collect: (findPart: (name: ID) => Runtime | null) => {
      const runtime = findPart(feature.id);

      return runtime === null ? [] : feature.contribute(runtime);
    },
  };
}

function getDependencyName<Name extends FeatureID>(peer: Dependency<Name>): Name {
  return peer.part.name;
}

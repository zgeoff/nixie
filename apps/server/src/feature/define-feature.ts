import type { FeatureID } from '@heynixie/contract';
import type { Projection } from '@heynixie/log/records';
import type { CorePartValues } from '../part/server-part-values';
import type { PartReader } from '../types';
import type { Contribution, FeatureProvider } from './types';

interface Dependency {
  readonly part: {
    readonly name: FeatureID;
    readonly start: (...args: never[]) => Promise<unknown>;
  };
}

type Need = keyof CorePartValues | Dependency;

// A feature reference supplies both the name to wait for and the type returned by its starter.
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
  const part = {
    name: feature.id,
    feature: feature.id,
    needs: feature.needs.map((need) => getPartName(need)),
    requires: [
      ...(feature.requires ?? []),
      ...feature.needs.flatMap((need) => (typeof need === 'string' ? [] : [need.part.name])),
    ],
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

function getPartName<N extends Need>(need: N): keyof Inputs<N>;

function getPartName(need: Need): keyof CorePartValues | FeatureID {
  return typeof need === 'string' ? need : need.part.name;
}

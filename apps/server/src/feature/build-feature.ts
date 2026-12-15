import type { FeatureID } from '@heynixie/contract';
import type { RecordTopics } from '@heynixie/log/records';
import type { ServerPartValues } from '../part/server-part-values';
import type { AnyPartDeclaration, FeatureContribution, PartDeclaration } from '../types';
import type { EarlyContribution, FeatureConfig, FeatureHistory } from './types';

interface Feature<ID extends FeatureID, History, Dependencies extends unknown[], Runtime> {
  readonly id: ID;
  readonly isEnabled: (config: FeatureConfig) => boolean;
  readonly history: History;
  readonly early?: EarlyContribution;
  readonly topics?: RecordTopics;
  readonly contribute: (runtime: Runtime) => FeatureContribution;
  readonly install?: readonly (AnyPartDeclaration<ServerPartValues> & {
    readonly feature?: never;
  })[];
  readonly start: (...dependencies: Dependencies) => Promise<Runtime>;
}

type PartName = keyof ServerPartValues;

interface Wiring<Need extends PartName, Dependencies> {
  readonly needs: readonly Need[];
  readonly requires?: readonly FeatureID[];
  readonly buildDependencies: (
    get: <Key extends Need>(name: Key) => ServerPartValues[Key],
  ) => Dependencies;
}

export function buildFeature<
  History extends FeatureHistory,
  Dependencies extends unknown[],
  ID extends FeatureID,
  Runtime,
  Need extends PartName,
>(
  feature: Feature<ID, History, Dependencies, Runtime>,
  wiring: Wiring<Need, readonly [...Dependencies]>,
) {
  const part: PartDeclaration<ServerPartValues, `feature:${ID}`> = {
    name: `feature:${feature.id}`,
    feature: feature.id,
    needs: wiring.needs,
    ...(wiring.requires === undefined ? {} : { requires: wiring.requires }),
    start: async (parts) => {
      const runtime = await feature.start(...wiring.buildDependencies(parts.get));

      return feature.contribute(runtime);
    },
  };

  return {
    id: feature.id,
    isEnabled: feature.isEnabled,
    history: feature.history,
    early: feature.early ?? {},
    topics: feature.topics ?? null,
    install: feature.install ?? [],
    part,
  };
}

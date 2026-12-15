import type { FeatureID } from '@heynixie/contract';
import type { ServerPartValues } from '../part/server-part-values';
import type { AnyPartDeclaration, PartDeclaration } from '../types';

interface Feature<History, Dependencies extends unknown[], Runtime> {
  readonly id: FeatureID;
  readonly history: History;
  readonly install?: readonly (AnyPartDeclaration<ServerPartValues> & {
    readonly feature?: never;
  })[];
  readonly start: (...dependencies: Dependencies) => Promise<Runtime>;
}

type PartName = keyof ServerPartValues;

interface Wiring<Name extends PartName, Need extends PartName, Dependencies> {
  readonly name: Name;
  readonly needs: readonly Need[];
  readonly requires?: readonly FeatureID[];
  readonly buildDependencies: (
    get: <Key extends Need>(name: Key) => ServerPartValues[Key],
  ) => Dependencies;
}

export function buildFeature<
  History,
  Dependencies extends unknown[],
  Name extends PartName,
  Need extends PartName,
>(
  feature: Feature<History, Dependencies, ServerPartValues[Name]>,
  wiring: Wiring<Name, Need, readonly [...Dependencies]>,
) {
  const part: PartDeclaration<ServerPartValues, Name> = {
    name: wiring.name,
    feature: feature.id,
    needs: wiring.needs,
    ...(wiring.requires === undefined ? {} : { requires: wiring.requires }),
    start: (parts) => feature.start(...wiring.buildDependencies(parts.get)),
  };

  return { history: feature.history, install: feature.install ?? [], part };
}

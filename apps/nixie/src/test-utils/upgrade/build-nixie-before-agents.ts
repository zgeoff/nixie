import { listNixieSurfaces } from '../../loop/list-nixie-surfaces.ts';
import { assembleNixie } from '../../start/assemble-nixie.ts';
import type { Nixie } from '../../start/assemble-nixie.ts';
import { buildNixieFeatures } from '../../start/build-nixie-features.ts';
import type { NixieFeatures } from '../../start/build-nixie-features.ts';
import { buildNixieTables } from '../../start/build-nixie-tables.ts';
import type { NixieTables } from '../../start/build-nixie-tables.ts';
import { makeNixieReach } from '../../start/make-nixie-reach.ts';
import { keepRows } from '../../start/test-utils/keep-rows.ts';
import type { Actors, NixieParts, UntypedFeature } from '../../start/types.ts';

// Today's standard distribution without the agents feature and its operations. It stands in for a
// release made before agents, whose own code a test can't run.
export function buildNixieBeforeAgents(actors: Actors, parts: NixieParts): Nixie {
  const built = buildNixieFeatures(
    actors,
    parts,
    makeNixieReach((): NixieTables => tables),
    listNixieSurfaces,
  );

  const features: [...NixieFeatures['features'], ...UntypedFeature[]] = [...built.features];

  features.splice(
    features.findIndex((feature) => feature.name === 'agents'),
    1,
  );

  const own = buildNixieTables(parts, features);

  const tables = {
    features: own.features,
    capabilities: keepRows(own.capabilities, isNotAgents),
    grantable: keepRows(own.grantable, isNotAgents),
  };

  return assembleNixie(actors, parts, built, tables);
}

function isNotAgents(name: string): boolean {
  return !name.startsWith('agents.');
}

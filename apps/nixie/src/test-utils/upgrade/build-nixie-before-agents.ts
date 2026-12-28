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

// Today's standard distribution without the agents feature, its operations, its policy guard and the
// first agent that a start records. It stands in for a release made before agents, whose own code a
// test can't run.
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

  const agents: NixieFeatures['assistant']['agents'] = {
    ...built.assistant.agents,
    guardPolicy: (policy) => policy,
    registerOriginal: () => Promise.resolve({ kind: 'kept', agentID: 'none' }),
  };

  return assembleNixie(
    actors,
    parts,
    { ...built, assistant: { ...built.assistant, agents } },
    tables,
  );
}

function isNotAgents(name: string): boolean {
  return !name.startsWith('agents.');
}

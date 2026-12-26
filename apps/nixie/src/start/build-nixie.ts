import { listNixieSurfaces } from '../loop/list-nixie-surfaces.ts';
import { assembleNixie } from './assemble-nixie.ts';
import type { Nixie } from './assemble-nixie.ts';
import { buildNixieFeatures } from './build-nixie-features.ts';
import { buildNixieTables } from './build-nixie-tables.ts';
import type { NixieTables } from './build-nixie-tables.ts';
import { makeNixieReach } from './make-nixie-reach.ts';
import type { Actors, NixieParts } from './types.ts';

// The standard distribution for the installation's actors. Install, start, the one-time import and
// each test call it.
export function buildNixie(actors: Actors, parts: NixieParts): Nixie {
  // The tables are made over the features. Nobody asks for them before the host runs.
  const built = buildNixieFeatures(
    actors,
    parts,
    makeNixieReach((): NixieTables => tables),
    listNixieSurfaces,
  );

  const tables = buildNixieTables(parts, built.features);

  return assembleNixie(actors, parts, built, tables);
}

import type { Nixie } from '../assemble-nixie.ts';
import { buildNixie } from '../build-nixie.ts';
import type { Actors, NixieParts } from '../types.ts';
import type { AddToNixie, PickedSurfaces } from './types.ts';
import { wireTestNixie } from './wire-test-nixie.ts';

// The plan alone, with what the test adds to its features and its tables, and the surfaces it picks.
export function buildTestNixie(
  actors: Actors,
  parts: NixieParts,
  add?: AddToNixie,
  surfaces?: PickedSurfaces,
): Nixie {
  if (add === undefined && surfaces === undefined) {
    return buildNixie(actors, parts);
  }

  return wireTestNixie(actors, parts, add, surfaces).nixie;
}

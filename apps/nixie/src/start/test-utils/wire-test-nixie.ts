import type { NixieReach } from '../../loop/build-nixie-assistant.ts';
import { listNixieSurfaces } from '../../loop/list-nixie-surfaces.ts';
import { assembleNixie } from '../assemble-nixie.ts';
import type { Nixie } from '../assemble-nixie.ts';
import type { NixieCapabilities } from '../build-nixie-capabilities.ts';
import { buildNixieFeatures } from '../build-nixie-features.ts';
import type { NixieFeatures } from '../build-nixie-features.ts';
import { buildNixieTables } from '../build-nixie-tables.ts';
import type { NixieTables } from '../build-nixie-tables.ts';
import { makeNixieReach } from '../make-nixie-reach.ts';
import type { Actors, NixieParts, UntypedFeature } from '../types.ts';
import type { AddToNixie, PickedSurfaces } from './types.ts';

interface WiredTestNixie {
  readonly nixie: Nixie;

  // What the assistant reads the tables through, which the plan doesn't hold.
  readonly reach: NixieReach;
}

// The plan with what the test adds and picks, beside what its assistant reads the tables through.
export function wireTestNixie(
  actors: Actors,
  parts: NixieParts,
  add?: AddToNixie,
  surfaces?: PickedSurfaces,
): WiredTestNixie {
  const reach = makeNixieReach((): NixieTables => tables);
  const listSurfaces = surfaces?.listSurfaces ?? listNixieSurfaces;
  const built = buildNixieFeatures(actors, parts, reach, listSurfaces);
  const added = add?.(built.vault, built.spending, built) ?? { features: [], rows: {} };

  const isKept = (name: string) =>
    name !== surfaces?.missingRow &&
    (surfaces?.hasRecordings !== false || !name.startsWith('recordings.')) &&
    (surfaces?.hasScripts !== false || !name.startsWith('scripts'));

  const features: [...NixieFeatures['features'], ...UntypedFeature[]] = [
    ...built.features,
    ...added.features,
  ];

  if (surfaces?.hasScripts === false) {
    features.splice(
      features.findIndex((feature) => feature.name === 'scripts'),
      1,
    );
  }

  if (surfaces?.hasRecordings === false) {
    features.splice(
      features.findIndex((feature) => feature.name === 'recordings'),
      1,
    );
  }

  const own = buildNixieTables(parts, features);

  const tables = {
    features: own.features,
    capabilities: keepRows(addRows(own.capabilities, added.rows), isKept),
  };

  return { nixie: assembleNixie(actors, parts, built, tables), reach };
}

// The table without the rows that the test takes out, whichever way a caller reads it.
function keepRows(table: NixieCapabilities, isKept: (name: string) => boolean): NixieCapabilities {
  return {
    ...table,
    rows: table.rows.filter((name) => isKept(name)),
    for: (caller) =>
      table.for(caller).filter((reached) => typeof reached !== 'string' || isKept(reached)),
    forKind: (kind) => table.forKind(kind).filter((name) => isKept(name)),
  };
}

// The table with the added rows after its own, whichever way a caller reads it.
function addRows(
  table: NixieCapabilities,
  rows: ReturnType<AddToNixie>['rows'],
): NixieCapabilities {
  const names = Object.keys(rows);

  return {
    ...table,
    rows: [...table.rows, ...names],
    callers: [...new Set([...table.callers, ...Object.values(rows).flat()])],
    for: (caller) => {
      const own = table.for(caller);

      return [
        ...own,
        ...names.filter(
          (name): name is Extract<(typeof own)[number], string> =>
            rows[name]?.includes(caller) === true,
        ),
      ];
    },
    forKind: (kind) => [
      ...table.forKind(kind),
      ...names.filter((name) => rows[name]?.includes(kind) === true),
    ],
  };
}

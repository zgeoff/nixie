import type { Network } from '@heynixie/network';
import { listNixieSurfaces } from '../../loop/list-nixie-surfaces.ts';
import { assembleNixie } from '../assemble-nixie.ts';
import type { Nixie } from '../assemble-nixie.ts';
import type { NixieCapabilities } from '../build-nixie-capabilities.ts';
import { buildNixieFeatures } from '../build-nixie-features.ts';
import type { NixieFeatures } from '../build-nixie-features.ts';
import { buildNixieTables } from '../build-nixie-tables.ts';
import type { NixieTables } from '../build-nixie-tables.ts';
import { buildNixie } from '../build-nixie.ts';
import { makeNixieReach } from '../make-nixie-reach.ts';
import { openPublicNetwork } from '../open-nixie-host.ts';
import type { OpenedHost } from '../open-nixie-host.ts';
import { startWiredHost } from '../start-nixie-host.ts';
import type { NixieStartConfig, NixieStartDeps } from '../start-nixie-host.ts';
import type { Actors, NixieParts, UntypedFeature } from '../types.ts';

type Rows = Readonly<Record<string, readonly string[]>>;

interface AddedToNixie {
  readonly features: readonly UntypedFeature[];

  // Who may ask for each added operation, such as you or the conversation.
  readonly rows: Rows;
}

export type AddToNixie = (vault: NixieFeatures['vault']) => AddedToNixie;

export interface TestNixiePlan {
  readonly config: NixieStartConfig;
  readonly deps: NixieStartDeps;

  // What the test adds, built on the plan's own vault.
  readonly add?: AddToNixie;

  // The way out in place of the real network.
  readonly network?: Network;
}

// Starts the standard distribution as nixie start does, with what the test adds to its plan.
// Nothing here registers a cleanup: the caller stops the host.
export function startTestNixie(plan: TestNixiePlan): Promise<OpenedHost> {
  const network = plan.network;

  return startWiredHost(plan.config, plan.deps, {
    openNetwork: network === undefined ? openPublicNetwork : () => network,
    buildNixie: (actors, parts) => buildTestNixie(actors, parts, plan.add),
  });
}

// The plan alone, with what the test adds to its features and its tables.
export function buildTestNixie(actors: Actors, parts: NixieParts, add?: AddToNixie): Nixie {
  if (add === undefined) {
    return buildNixie(actors, parts);
  }

  const built = buildNixieFeatures(
    actors,
    parts,
    makeNixieReach((): NixieTables => tables),
    listNixieSurfaces,
  );

  const added = add(built.vault);
  const own = buildNixieTables(parts, [...built.features, ...added.features]);

  const tables = {
    features: own.features,
    capabilities: addRows(own.capabilities, added.rows),
    grantable: addRows(own.grantable, added.rows),
  };

  return assembleNixie(actors, parts, built, tables);
}

// The table with the added rows after its own, whichever way a caller reads it.
function addRows(table: NixieCapabilities, rows: Rows): NixieCapabilities {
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

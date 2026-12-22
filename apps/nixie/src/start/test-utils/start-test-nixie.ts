import type { WaysOut } from '@heynixie/network';
import type { NixieCapabilities } from '../build-nixie-capabilities.ts';
import {
  assembleNixieFeatures,
  buildNixieFeatureParts,
  buildNixieTables,
} from '../build-nixie-features.ts';
import type { NixieFeatureParts } from '../build-nixie-features.ts';
import { assembleNixie, toFeatureOptions } from '../build-nixie.ts';
import type { Nixie, NixieParts } from '../build-nixie.ts';
import { openPublicNetwork } from '../open-nixie-host.ts';
import type { OpenedHost } from '../open-nixie-host.ts';
import { startWiredHost } from '../start-nixie-host.ts';
import type { NixieStartConfig, NixieStartDeps } from '../start-nixie-host.ts';
import type { Actors, UntypedFeature } from '../types.ts';

type Rows = Readonly<Record<string, readonly string[]>>;

interface AddedToNixie {
  readonly features: readonly UntypedFeature[];

  // Who may ask for each added operation, such as you or the conversation.
  readonly rows: Rows;
}

export type AddToNixie = (vault: NixieFeatureParts['vault']) => AddedToNixie;

export interface TestNixiePlan {
  readonly config: NixieStartConfig;
  readonly deps: NixieStartDeps;

  // What the test adds, built on the plan's own vault.
  readonly add?: AddToNixie;

  // The way out in place of the real network.
  readonly network?: WaysOut;
}

// Starts the standard distribution as nixie start does, with what the test adds to its plan. A
// child process can call it too, so nothing here registers a cleanup: the caller stops the host.
export function startTestNixie(plan: TestNixiePlan): Promise<OpenedHost> {
  const network = plan.network;

  return startWiredHost(plan.config, plan.deps, {
    openNetwork: network === undefined ? openPublicNetwork : () => network,
    buildNixie: (actors, parts) => buildTestNixie(actors, parts, plan.add),
  });
}

export function buildTestNixie(
  actors: Actors,
  parts: NixieParts,
  add: AddToNixie = () => ({ features: [], rows: {} }),
): Nixie {
  const options = toFeatureOptions(parts);
  const featureParts = buildNixieFeatureParts(actors, options);
  const added = add(featureParts.vault);
  const tables = buildNixieTables([...featureParts.features, ...added.features], options);

  const built = assembleNixieFeatures(
    actors,
    featureParts,
    {
      capabilities: addRows(tables.capabilities, added.rows),
      grantable: addRows(tables.grantable, added.rows),
      operations: tables.operations,
      features: tables.features,
    },
    options,
  );

  return assembleNixie(
    actors,
    { ...built, features: [...built.features, ...added.features] },
    parts,
  );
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

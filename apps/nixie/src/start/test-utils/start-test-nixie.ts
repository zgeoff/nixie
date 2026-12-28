import type { AgentSurface } from '@heynixie/agent';
import type { Network } from '@heynixie/network';
import type { NixieReach } from '../../loop/build-nixie-assistant.ts';
import { listNixieSurfaces } from '../../loop/list-nixie-surfaces.ts';
import type { NixieExecute } from '../../loop/list-nixie-surfaces.ts';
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
import type { NixieStartConfig, NixieStartDeps } from '../start-nixie-host.ts';
import type { Actors, NixieParts, UntypedFeature } from '../types.ts';
import { startInlineNixie } from './start-inline-nixie.ts';

type Rows = Readonly<Record<string, readonly string[]>>;

interface AddedToNixie {
  readonly features: readonly UntypedFeature[];

  // Who may ask for each added operation, such as you or the conversation.
  readonly rows: Rows;
}

// The surfaces in place of the standard distribution's own.
export interface PickedSurfaces {
  readonly listSurfaces: (execute: NixieExecute) => readonly AgentSurface[];

  // Takes scripts out, as whoever wants no execute does.
  readonly hasScripts: boolean;

  // A row that the capabilities table lacks, though its operation is installed.
  readonly missingRow?: string;
}

export type AddToNixie = (
  vault: NixieFeatures['vault'],
  spending: NixieFeatures['spending'],
  built: Pick<NixieFeatures, 'features' | 'services'>,
) => AddedToNixie;

export interface TestNixiePlan {
  readonly config: NixieStartConfig;
  readonly deps: NixieStartDeps;

  // What the test adds, built on the plan's own vault, spending, features and services.
  readonly add?: AddToNixie;

  readonly surfaces?: PickedSurfaces;

  // The way out in place of the real network.
  readonly network?: Network;

  // A fake guest needs no ports held until the test process exits.
  readonly guestProxies?: NixieParts['guestProxies'];

  // Hears the nixie that starts, for a test that reads its installed features.
  readonly onBuilt?: (nixie: Nixie) => void;
}

// Use it for how the standard distribution is wired; for what a feature does, use startTestDistribution.
// Starts as nixie start does, adding what the test gives, with its queries on the test's thread.
// Nothing here registers a cleanup: the caller stops the host.
export function startTestNixie(plan: TestNixiePlan): Promise<OpenedHost> {
  const network = plan.network;

  return startInlineNixie(plan.config, plan.deps, {
    openNetwork: network === undefined ? openPublicNetwork : () => network,
    buildNixie: (actors, parts) => {
      const wired =
        plan.guestProxies === undefined ? parts : { ...parts, guestProxies: plan.guestProxies };

      const nixie = buildTestNixie(actors, wired, plan.add, plan.surfaces);

      plan.onBuilt?.(nixie);

      return nixie;
    },
  });
}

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

interface WiredTestNixie {
  readonly nixie: Nixie;

  // What the assistant was wired with, which the plan doesn't hold.
  readonly reach: NixieReach;
  readonly surfaces: readonly AgentSurface[];
}

// The same plan, beside what its assistant reads the tables and the model's surfaces through.
export function wireTestNixie(
  actors: Actors,
  parts: NixieParts,
  add?: AddToNixie,
  surfaces?: PickedSurfaces,
): WiredTestNixie {
  const reach = makeNixieReach((): NixieTables => tables);
  const listSurfaces = surfaces?.listSurfaces ?? listNixieSurfaces;
  const listed: AgentSurface[] = [];

  const built = buildNixieFeatures(actors, parts, reach, (execute) => {
    const own = listSurfaces(execute);

    listed.push(...own);

    return own;
  });

  const added = add?.(built.vault, built.spending, built) ?? { features: [], rows: {} };

  const isKept = (name: string) =>
    name !== surfaces?.missingRow &&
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

  const own = buildNixieTables(parts, features);

  const tables = {
    features: own.features,
    capabilities: keepRows(addRows(own.capabilities, added.rows), isKept),
    grantable: keepRows(addRows(own.grantable, added.rows), isKept),
  };

  return { nixie: assembleNixie(actors, parts, built, tables), reach, surfaces: listed };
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

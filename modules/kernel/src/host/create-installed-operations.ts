import { buildOwner } from '@heynixie/storage';
import { toBroughtReach } from '../authoring/to-brought-reach.ts';
import { kitKey } from '../feature-kit/kit-key.ts';
import type { FeatureTxScope, InstalledOperation, InstalledOperations } from '../kernel-parts.ts';
import type { AnyFeature, AnyScope } from '../types.ts';
import { isOperation } from './is-operation.ts';

export interface InstalledOperationsPlan {
  // Those that never change while nixie runs. The kernel adds its own before anything asks.
  readonly fixed: ReadonlyMap<string, InstalledOperation>;

  // The features there from the start, of which some bring others while nixie runs.
  readonly bringers: readonly AnyFeature[];

  // Every feature and service by name, which no brought one may take. A brought one gets a scope
  // of its own here, and keeps it, because an attempt may still be out when it goes.
  readonly owners: Map<string, FeatureTxScope['owner']>;
}

// Every operation there is now. Brought features are asked for each time, so one that came with a
// commit is there for the next.
export function createInstalledOperations(plan: InstalledOperationsPlan): InstalledOperations {
  const taken = new Set(plan.owners.keys());

  const collectBrought = () => {
    const operations = new Map<string, InstalledOperation>();

    const leftOut: { name: string; reason: string }[] = [];

    const seen = new Set<string>();

    const brought = plan.bringers.flatMap((bringer) =>
      (bringer.features?.() ?? []).map((feature) => ({ feature, by: bringer.name })),
    );

    for (const entry of brought) {
      const feature = entry.feature;
      const issue = findFeatureIssue(feature, taken, seen);

      if (issue !== null) {
        leftOut.push({ name: feature.name, reason: issue });
        continue;
      }

      seen.add(feature.name);

      if (!plan.owners.has(feature.name)) {
        plan.owners.set(feature.name, buildOwner<AnyScope['tables']>(feature.name, []));
      }

      for (const [name, operation] of Object.entries(feature.operations)) {
        if (!isBroughtName(name, feature.name) || !isOperation(operation)) {
          leftOut.push({ name, reason: 'its name or its parts are not ones nixie can use' });
          continue;
        }

        operations.set(name, {
          name,
          feature: feature.name,
          operation,
          effects: operation.effects ?? [toEffect(name)],
          outside: null,
          kernelImpact: null,
          storesResult: true,
          broughtBy: entry.by,
        });
      }
    }

    return { operations, leftOut };
  };

  return {
    get: (name) => plan.fixed.get(name) ?? collectBrought().operations.get(name),
    values: () => [...plan.fixed.values(), ...collectBrought().operations.values()],
    listBrought: (by) =>
      [...collectBrought().operations.values()].filter((entry) => entry.broughtBy === by),
    listLeftOut: () => collectBrought().leftOut,
    findBringer: (name) =>
      plan.bringers.find(
        (bringer) => bringer.features !== null && toBroughtReach(bringer.name) === name,
      )?.name ?? null,
    canBeBrought: (name) =>
      plan.bringers.some((bringer) => bringer.features !== null) &&
      !taken.has(name.slice(0, name.indexOf('.'))),
  };
}

const FEATURE_NAME = /^[a-z][a-z0-9]{0,31}$/u;

// A brought feature has operations, and nothing that a start must set up or that brings others.
function findFeatureIssue(
  feature: AnyFeature,
  taken: ReadonlySet<string>,
  seen: ReadonlySet<string>,
): string | null {
  if (!FEATURE_NAME.test(feature.name)) {
    return 'its name must be up to 32 lowercase letters and digits, starting with a letter';
  }

  if (taken.has(feature.name)) {
    return `${feature.name} is already the name of a part of nixie`;
  }

  if (seen.has(feature.name)) {
    return `another brought feature is named ${feature.name}`;
  }

  if (feature.features !== null) {
    return 'a brought feature may not bring others';
  }

  const extra = [
    ...feature.workers,
    ...feature.projections,
    ...feature.inMemory,
    ...feature.uses,
    ...feature[kitKey].migrations,
    ...Object.keys(feature.subjects),
  ];

  return extra.length === 0
    ? null
    : 'it may have only operations, because whatever else a feature has is set up as nixie starts';
}

const OPERATION_WORD = /^[A-Za-z0-9._-]{1,128}$/u;

function isBroughtName(name: string, feature: string): boolean {
  return name.startsWith(`${feature}.`) && OPERATION_WORD.test(name.slice(feature.length + 1));
}

function toEffect(name: string): `${string}.${string}` {
  const dot = name.indexOf('.');

  return `${name.slice(0, dot)}.${name.slice(dot + 1)}`;
}

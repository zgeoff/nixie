import { buildOwner } from '@heynixie/storage';
import { toBroughtReach } from '../authoring/to-brought-reach.ts';
import { kitKey } from '../feature-kit/kit-key.ts';
import type { FeatureTxScope, InstalledOperation, InstalledOperations } from '../kernel-parts.ts';
import type { AnyScope, Feature, LeftOut } from '../types.ts';
import { buildToolName } from './build-tool-name.ts';
import { findDeclaredIssue } from './find-declared-issue.ts';
import { hasSecretFields } from './has-secret-fields.ts';
import { isOperation } from './is-operation.ts';

export interface InstalledOperationsPlan {
  // Those there from the start, which never change while nixie runs. The kernel adds its own
  // before anything asks.
  readonly fixed: ReadonlyMap<string, InstalledOperation>;

  // The features there from the start that bring others.
  readonly bringers: readonly Feature[];

  // The names no brought feature may take: every feature's, the kernel's and each reserved one.
  readonly taken: ReadonlySet<string>;

  // The features, services and the kernel, which are there from the start.
  readonly installed: ReadonlySet<string>;

  // Each feature's owner by name. A brought feature gets an owner with no tables here, and keeps it
  // after it goes, so an action already under way still finds its scope.
  readonly owners: Map<string, FeatureTxScope['owner']>;
}

interface Brought {
  readonly operations: ReadonlyMap<string, InstalledOperation>;
  readonly leftOut: readonly LeftOut[];
}

// Asks the bringers for their features on each call, so one that came with a commit is there for
// the next read, and one that went is gone.
export function createInstalledOperations(plan: InstalledOperationsPlan): InstalledOperations {
  // Nothing may list tools, or ask for anything else here, before the kernel has opened, because the
  // names of the kernel's own operations would then stay missing.
  let fixedToolNames: ReadonlySet<string> | null = null;

  const collectNow = (): Brought => {
    fixedToolNames ??= collectToolNames(plan.fixed);

    const brought = collectBrought(plan, fixedToolNames);

    for (const entry of brought.operations.values()) {
      if (!plan.owners.has(entry.feature)) {
        plan.owners.set(entry.feature, buildOwner<AnyScope['tables']>(entry.feature, []));
      }
    }

    return brought;
  };

  return {
    get: (name) => plan.fixed.get(name) ?? collectNow().operations.get(name),
    values: () => [...plan.fixed.values(), ...collectNow().operations.values()],
    listBrought: (by) =>
      [...collectNow().operations.values()].filter((entry) => entry.broughtBy === by),
    listLeftOut: () => collectNow().leftOut,
    findBringer: (name) =>
      plan.bringers.find((bringer) => toBroughtReach(bringer.name) === name)?.name ?? null,
    hasFeature: (name) => plan.installed.has(name),
  };
}

// A model can't tell two tool names apart by case, so each is kept folded.
function collectToolNames(fixed: InstalledOperationsPlan['fixed']): ReadonlySet<string> {
  return new Set(
    [...fixed.values()].map((entry) =>
      buildToolName(entry.name, entry.operation.toolName).toLowerCase(),
    ),
  );
}

// Every operation the bringers bring now, and what they brought that nixie can't take. Of two that
// clash, the one listed first stays.
function collectBrought(
  plan: Pick<InstalledOperationsPlan, 'bringers' | 'taken'>,
  fixedToolNames: ReadonlySet<string>,
): Brought {
  const operations = new Map<string, InstalledOperation>();

  const leftOut: LeftOut[] = [];

  const names = new Set<string>();
  const toolNames = new Set<string>();

  const isToolNameTaken = (toolName: string) =>
    fixedToolNames.has(toolName) || toolNames.has(toolName);

  for (const bringer of plan.bringers) {
    for (const feature of bringer.features?.() ?? []) {
      const issue = findFeatureIssue(feature, plan.taken, names);

      if (issue !== null) {
        leftOut.push({ name: feature.name, reason: issue });
        continue;
      }

      names.add(feature.name);

      for (const [name, operation] of Object.entries(feature.operations)) {
        const toolName = buildToolName(name, operation.toolName);

        const reason = findOperationIssue(
          { name, feature: feature.name, operation, toolName },
          isToolNameTaken,
        );

        if (reason !== null) {
          leftOut.push({ name, reason });
          continue;
        }

        toolNames.add(toolName.toLowerCase());

        operations.set(name, {
          name,
          feature: feature.name,
          about: feature.about,
          operation,
          effects: operation.effects ?? [`${feature.name}.${name.slice(feature.name.length + 1)}`],
          outside: null,
          kernelImpact: null,
          storesResult: true,
          broughtBy: bringer.name,
        });
      }
    }
  }

  return { operations, leftOut };
}

const FEATURE_NAME = /^[a-z][a-z0-9]{0,31}$/u;

// A brought feature has operations only, because whatever else a feature has is set up as nixie
// starts.
function findFeatureIssue(
  feature: Feature,
  taken: ReadonlySet<string>,
  names: ReadonlySet<string>,
): string | null {
  if (!FEATURE_NAME.test(feature.name)) {
    return 'its name must be up to 32 lowercase letters and digits, starting with a letter';
  }

  if (taken.has(feature.name)) {
    return `${feature.name} is already the name of a part of nixie`;
  }

  if (names.has(feature.name)) {
    return `another brought feature is named ${feature.name}`;
  }

  if (feature.features !== null) {
    return 'a brought feature may not bring others';
  }

  const extra = [
    ...Object.keys(feature.subjects),
    ...feature[kitKey].migrations,
    ...feature[kitKey].eventMigrations,
    ...feature.workers,
    ...feature.projections,
    ...feature.inMemory,
  ];

  return extra.length === 0
    ? null
    : 'it may have only operations, because whatever else a feature has is set up as nixie starts';
}

interface BroughtOperation {
  readonly name: string;
  readonly feature: string;
  readonly operation: InstalledOperation['operation'];
  readonly toolName: string;
}

// The part of a brought operation's name after its feature's, as a server may name a tool.
const OPERATION_WORD = /^[A-Za-z0-9._-]{1,128}$/u;
const TOOL_NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/u;

function findOperationIssue(
  brought: BroughtOperation,
  isToolNameTaken: (toolName: string) => boolean,
): string | null {
  const prefix = `${brought.feature}.`;

  if (!brought.name.startsWith(prefix) || !OPERATION_WORD.test(brought.name.slice(prefix.length))) {
    return `name it as ${brought.feature}.<action>, in letters, digits, dots, hyphens and underscores`;
  }

  if (!isOperation(brought.operation)) {
    return 'it needs a description, input and output schemas, and impact, describe and apply functions';
  }

  if (hasSecretFields(brought.operation) && brought.operation.send !== undefined) {
    return 'it keeps secret fields and declares a send, whose later checks need its input and result whole';
  }

  const declaredIssue = findDeclaredIssue(brought.feature, brought.name, brought.operation);

  if (declaredIssue !== null) {
    return declaredIssue;
  }

  if (!TOOL_NAME.test(brought.toolName)) {
    return `its tool name ${brought.toolName} must be letters, digits and underscores, starting with a letter, at most 64 long`;
  }

  if (isToolNameTaken(brought.toolName.toLowerCase())) {
    return `nixie already has the tool name ${brought.toolName}`;
  }

  return null;
}

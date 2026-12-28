import type { AgentSurface } from '@heynixie/agent';
import type { Feature } from '@heynixie/kernel';
import type { TaskTool } from '../types.ts';
import { KEPT_OPERATIONS } from '../work/constants.ts';
import { pickToolName } from './pick-tool-name.ts';

const KEPT: ReadonlySet<string> = new Set(KEPT_OPERATIONS);

export interface TaskToolFacts {
  // The kind of thread the tools are for, by its feature's name. Left out, a task.
  readonly kind?: string;

  // A task keeps permission to use a tool even while this host lacks the service to run it.
  readonly grantable: readonly string[];

  // The same column as this deployment can run it.
  readonly usable: readonly string[];

  // The triggers in the column, which are no tools.
  readonly triggers: readonly string[];

  // The operations that nixie's own features and services declare.
  readonly operations: Feature['operations'];

  // The features installed now, some of which bring others, as one brings each server's tools.
  readonly features: readonly Feature[];

  // The surfaces of the model, some of which keep operations to themselves.
  readonly surfaces: readonly Pick<AgentSurface, 'operations'>[];
}

// The tools a thread may be given: nixie's own in its kind's column, then those that a feature brings to
// that kind. What a task keeps anyway is none of a task's, and any other thread has to be given it. A trigger shares the column and is no tool. What a surface keeps to itself is one tool: a task is
// given its first operation, and gets the others that the column names with it.
export function pickTaskTools(facts: TaskToolFacts): readonly TaskTool[] {
  const kind = facts.kind ?? 'tasks';

  const kept = new Map(
    facts.surfaces.flatMap((surface) => {
      const [first, ...rest] = surface.operations;

      return first === undefined
        ? []
        : [[first, rest.filter((name) => facts.grantable.includes(name))] as const];
    }),
  );

  const covered = new Set([...kept.values()].flat());

  const own = facts.grantable
    .filter(
      (name) =>
        !(kind === 'tasks' && KEPT.has(name)) &&
        !facts.triggers.includes(name) &&
        !isBroughtReach(name) &&
        !covered.has(name),
    )
    .map((operation) => ({
      name: pickToolName(operation, facts.operations),
      operation,
      broughtBy: null,
      covers: kept.get(operation) ?? [],
      canRun: facts.usable.includes(operation),
    }));

  const brought = facts.features
    .filter((feature) => feature.usableBy.includes(kind))
    .flatMap((bringer) =>
      (bringer.features?.() ?? []).flatMap((feature) =>
        Object.keys(feature.operations).map((operation) => ({
          name: pickToolName(operation, feature.operations),
          operation,
          broughtBy: bringer.name,
          canRun: true,
        })),
      ),
    );

  return [...own, ...brought];
}

// What the column calls all that one feature brings, whose tools are listed one by one.
function isBroughtReach(name: string): boolean {
  return !name.includes('.');
}

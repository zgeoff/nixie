import type { AgentSurface } from '@heynixie/agent';
import { KERNEL_TOOL_NAMES } from '@heynixie/kernel';
import type { Feature } from '@heynixie/kernel';
import type { TaskTool } from '@heynixie/tasks';
import { NIXIE_TRIGGERS, TASKS_FEATURE } from '../start/constants.ts';

// What a task keeps whatever it was given, so none is a choice of its own: its own operations, the
// kernel's that takes back a question, and the agent's that reads back what its own tools returned.
const KEPT: ReadonlySet<string> = new Set([
  'tasks.send',
  'tasks.end',
  'kernel.withdraw',
  'agent.read-results',
]);

const TRIGGERS: ReadonlySet<string> = new Set(NIXIE_TRIGGERS);

export interface TaskToolFacts {
  // The tasks column with a code runner set: every operation a task may be given, so an imported task
  // keeps its choice whether or not a runner is set.
  readonly grantable: readonly string[];

  // The same column as this deployment can run it.
  readonly usable: readonly string[];

  // The operations that nixie's own features and services declare.
  readonly operations: Feature['operations'];

  // The features installed now, some of which bring others, as one brings each server's tools.
  readonly features: readonly Feature[];

  // The surfaces of the model, some of which keep operations to themselves.
  readonly surfaces: readonly Pick<AgentSurface, 'operations'>[];
}

// The tools a task may be given: nixie's own in the tasks column, then those that a feature brings to
// tasks. A trigger shares the column and is no tool. What a surface keeps to itself is one tool: a task is
// given its first operation, and gets the others that the column names with it.
export function pickTaskTools(facts: TaskToolFacts): readonly TaskTool[] {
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
        !KEPT.has(name) && !TRIGGERS.has(name) && !isBroughtReach(name) && !covered.has(name),
    )
    .map((operation) => ({
      name: pickToolName(operation, facts.operations),
      operation,
      broughtBy: null,
      covers: kept.get(operation) ?? [],
      canRun: facts.usable.includes(operation),
    }));

  const brought = facts.features
    .filter((feature) => feature.usableBy.includes(TASKS_FEATURE))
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

const KERNEL_NAMES: ReadonlyMap<string, string> = new Map(Object.entries(KERNEL_TOOL_NAMES));

// The tool name the host lists the operation by, which maps dots and hyphens to underscores unless the
// operation names its own.
function pickToolName(operation: string, operations: Feature['operations']): string {
  return (
    operations[operation]?.toolName ??
    KERNEL_NAMES.get(operation) ??
    operation.replaceAll(/[.-]/gu, '_')
  );
}

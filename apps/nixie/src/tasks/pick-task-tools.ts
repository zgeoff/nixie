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
}

// The tools a task may be given: nixie's own in the tasks column, then those that a feature brings to
// tasks. A trigger shares the column and is no tool.
export function pickTaskTools(facts: TaskToolFacts): readonly TaskTool[] {
  const own = facts.grantable
    .filter((name) => !KEPT.has(name) && !TRIGGERS.has(name) && !isBroughtReach(name))
    .map((operation) => ({
      name: pickToolName(operation, facts.operations),
      operation,
      broughtBy: null,
      covers: listCovers(operation, facts.operations),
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

// The tool name the host lists the operation by, which maps dots and hyphens to underscores unless the
// operation names its own.
function pickToolName(operation: string, operations: Feature['operations']): string {
  return operations[operation]?.toolName ?? operation.replaceAll(/[.-]/gu, '_');
}

// The operations that a grant of this one brings with it. The kernel lets none that a feature brings
// while nixie runs do so.
function listCovers(operation: string, operations: Feature['operations']): readonly string[] {
  return Object.keys(operations).filter((name) => operations[name]?.grantedWith === operation);
}

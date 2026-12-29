import type { AgentSurface } from '@heynixie/agent';
import type { PermittedTool } from '@heynixie/agents';
import type { Feature } from '@heynixie/kernel';
import { pickToolName } from '@heynixie/tasks';
import { CONVERSATION_FEATURE } from '../start/constants.ts';

interface AssistantToolFacts {
  // the conversation's column, as this deployment can run it
  readonly column: readonly string[];

  // The triggers in the column, which are no tools.
  readonly triggers: readonly string[];

  // The operations that nixie's own features and services declare.
  readonly operations: Feature['operations'];

  // The features installed now, some of which bring others, as one brings each server's tools.
  readonly features: readonly Feature[];

  // The surfaces of the model, some of which keep operations to themselves.
  readonly surfaces: readonly Pick<AgentSurface, 'operations'>[];
}

// The tools the assistant has in the conversation now: nixie's own in its column, then those that a
// feature brings to it. What a surface keeps to itself is one tool, under its first operation.
export function pickAssistantTools(facts: AssistantToolFacts): readonly PermittedTool[] {
  const kept = new Map(
    facts.surfaces.flatMap((surface) => {
      const [first, ...rest] = surface.operations;

      return first === undefined
        ? []
        : [[first, rest.filter((name) => facts.column.includes(name))] as const];
    }),
  );

  const covered = new Set([...kept.values()].flat());

  const copyRead = 'models.read-copy';

  // A name with no dot stands for all that one feature brings, whose tools are listed one by one.
  const own = facts.column
    .filter(
      (name) =>
        name.includes('.') &&
        !facts.triggers.includes(name) &&
        !covered.has(name) &&
        name !== copyRead,
    )
    .map((operation) => ({
      operation,
      toolName: pickToolName(operation, facts.operations),
      covers:
        operation === 'models.inspect-reply-reference' ||
        operation === 'models.inspect-request-reference'
          ? [copyRead]
          : (kept.get(operation) ?? []),
    }));

  const brought = facts.features
    .filter((feature) => feature.usableBy.includes(CONVERSATION_FEATURE))
    .flatMap((bringer) => bringer.features?.() ?? [])
    .flatMap((feature) =>
      Object.keys(feature.operations).map((operation) => ({
        operation,
        toolName: pickToolName(operation, feature.operations),
        covers: [],
      })),
    );

  return [...own, ...brought];
}

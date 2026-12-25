import type { TaskTool } from '../../types.ts';
import type { GivenChoice } from './pick-given-choice.ts';
import { pickGivenTools } from './pick-given-tools.ts';

// The operations of the tools a task was given, with those that come with each.
export function pickGivenOperations(
  tools: readonly TaskTool[],
  choice: GivenChoice,
): readonly string[] {
  const given = pickGivenTools(tools, choice);

  return [...given.map((tool) => tool.operation), ...given.flatMap((tool) => tool.covers ?? [])];
}

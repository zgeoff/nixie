import type { TaskTool } from '../../types.ts';
import { pickGivenTools } from './pick-given-tools.ts';

// The operations of the tools a task was given, with those that come with each.
export function pickGivenOperations(
  tools: readonly TaskTool[],
  actions: readonly string[] | null,
): readonly string[] {
  const given = pickGivenTools(tools, actions);

  return [...given.map((tool) => tool.operation), ...given.flatMap((tool) => tool.covers ?? [])];
}

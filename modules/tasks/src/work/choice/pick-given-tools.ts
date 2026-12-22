import type { TaskTool } from '../../types.ts';
import { isCovered } from './is-covered.ts';

// The tools a task was given, or all of them.
export function pickGivenTools(
  tools: readonly TaskTool[],
  actions: readonly string[] | null,
): readonly TaskTool[] {
  return actions === null ? tools : tools.filter((tool) => isCovered(actions, tool.operation));
}

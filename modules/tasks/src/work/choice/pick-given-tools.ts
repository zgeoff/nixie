import type { TaskTool } from '../../types.ts';
import { isCovered } from './is-covered.ts';

// The tools a task was given that its runs can use now, or all of them.
export function pickGivenTools(
  tools: readonly TaskTool[],
  actions: readonly string[] | null,
): readonly TaskTool[] {
  return tools.filter(
    (tool) => tool.canRun && (actions === null || isCovered(actions, tool.operation)),
  );
}

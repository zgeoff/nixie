import type { TaskTool } from '../../types.ts';
import { isCovered } from './is-covered.ts';
import { isNamedOnly } from './is-named-only.ts';

// The tools a task was given that its runs can use now. null gives all but those that a list has to name.
export function pickGivenTools(
  tools: readonly TaskTool[],
  actions: readonly string[] | null,
): readonly TaskTool[] {
  return tools.filter(
    (tool) =>
      tool.canRun &&
      (actions === null ? !isNamedOnly(tool.operation) : isCovered(actions, tool.operation)),
  );
}

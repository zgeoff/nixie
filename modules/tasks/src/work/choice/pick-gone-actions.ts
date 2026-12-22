import type { TaskTool } from '../../types.ts';
import type { TaskAction } from '../types.ts';
import { isCovered } from './is-covered.ts';

// What a task was given that no tool answers to any more. The task keeps the choice, so a tool that
// comes back is its again.
export function pickGoneActions(
  choice: readonly TaskAction[] | null,
  tools: readonly TaskTool[],
): readonly TaskAction[] {
  return (choice ?? []).filter(
    (action) =>
      action.source !== 'trigger' &&
      !tools.some((tool) => isCovered([action.name], tool.operation)),
  );
}

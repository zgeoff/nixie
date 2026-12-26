import type { TaskTool } from '../../types.ts';
import { isGiven } from './is-given.ts';
import type { GivenChoice } from './pick-given-choice.ts';

// The tools a task was given that its runs can use now.
export function pickGivenTools(
  tools: readonly TaskTool[],
  choice: GivenChoice,
): readonly TaskTool[] {
  return tools.filter((tool) => tool.canRun && isGiven(choice, tool.operation));
}

import type { TaskTool } from '../../types.ts';
import type { TaskAction } from '../types.ts';
import { isGiven } from './is-given.ts';
import type { GivenChoice } from './pick-given-choice.ts';

// The operations that a task keeps, with those that come with each, whether or not a tool can run or is
// there now. A tool that is away stays the task's.
export function pickKeptOperations(
  tools: readonly TaskTool[],
  actions: readonly TaskAction[] | null,
  choice: GivenChoice,
): readonly string[] {
  const kept = tools.filter((tool) => isGiven(choice, tool.operation));

  const named = (actions ?? [])
    .filter((action) => action.source !== 'trigger' && isGiven(choice, action.name))
    .map((action) => action.name);

  return [
    ...new Set([
      ...named,
      ...kept.map((tool) => tool.operation),
      ...kept.flatMap((tool) => tool.covers ?? []),
    ]),
  ];
}

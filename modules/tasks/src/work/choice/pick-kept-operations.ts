import type { TaskTool } from '../../types.ts';
import type { TaskAction } from '../types.ts';

// The operations of the tools that a task was given, with those that come with each, whether or not the
// tool can run now.
export function pickKeptOperations(
  tools: readonly TaskTool[],
  actions: readonly TaskAction[],
): readonly string[] {
  const names = actions
    .filter((action) => action.source !== 'trigger')
    .map((action) => action.name);

  const known = tools.filter((tool) => names.includes(tool.operation));

  return [...names, ...known.flatMap((tool) => tool.covers ?? [])];
}

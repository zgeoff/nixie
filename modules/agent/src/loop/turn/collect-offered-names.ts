import { OWN_TOOL_NAMES } from '../constants.ts';
import type { Definitions } from './types.ts';

// The names of every tool a thread is offered, loaded or waiting, so loading one changes nothing here,
// and of what a tool can call.
// The search and the silent end come with a thread, so neither is ever news.
export function collectOfferedNames(
  definitions: Pick<Definitions, 'loaded' | 'carried' | 'groups'>,
): readonly string[] {
  const tools = [...definitions.loaded, ...definitions.carried];

  const names = [
    ...tools.map((tool) => tool.name),
    ...tools.flatMap((tool) => tool.catalog?.names ?? []),
    ...definitions.groups.flatMap((group) => group.waiting),
  ];

  return [...new Set(names)].filter((name) => !OWN_TOOL_NAMES.has(name)).toSorted();
}

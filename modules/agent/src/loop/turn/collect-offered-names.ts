import { OWN_TOOL_NAMES } from '../constants.ts';
import type { Definitions } from './types.ts';

// The names of every tool a thread is offered, loaded or waiting, so loading one changes nothing here.
// The search and the silent end come with a thread, so neither is ever news.
export function collectOfferedNames(
  definitions: Pick<Definitions, 'loaded' | 'carried' | 'groups'>,
): readonly string[] {
  const names = [
    ...[...definitions.loaded, ...definitions.carried].map((tool) => tool.name),
    ...definitions.groups.flatMap((group) => group.waiting),
  ];

  return [...new Set(names)].filter((name) => !OWN_TOOL_NAMES.has(name)).toSorted();
}

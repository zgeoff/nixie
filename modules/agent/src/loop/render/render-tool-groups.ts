import { TOOL_SEARCH_NAME } from '../../constants.ts';
import type { ToolGroup } from '../../types.ts';
import { renderOutsideLine } from '../../words/render/render-outside-line.ts';

// A line for each group of tools, then the names of those that a search loads, or null for no group.
// Words from outside nixie are in quotes, so they can't pass for another line.
export function renderToolGroups(groups: readonly ToolGroup[]): string | null {
  if (groups.length === 0) {
    return null;
  }

  const waiting = groups.flatMap((group) => group.waiting).toSorted();

  return [
    'Your tools, by group:',
    ...groups.map((group) => renderGroup(group)),
    ...(waiting.length === 0
      ? []
      : [
          '',
          `Deferred tools. You cannot call one of these until ${TOOL_SEARCH_NAME} loads it:`,
          ...waiting.map((name) => `- ${name}`),
        ]),
  ].join('\n');
}

function renderGroup(group: ToolGroup): string {
  if (group.about === null) {
    return `- ${group.name}`;
  }

  return group.isFromOutside
    ? `- ${group.name}: from outside nixie, in its own words: ${renderOutsideLine(group.about)}`
    : `- ${group.name}: ${group.about}`;
}

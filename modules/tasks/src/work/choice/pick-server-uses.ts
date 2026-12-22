import type { UseLimit } from '@heynixie/kernel';
import type { TaskTool } from '../../types.ts';
import { isCovered } from './is-covered.ts';

// The only servers' tools a run may use, under the feature that brings each: one tool by its
// operation, or a whole server by its area.
export function pickServerUses(
  actions: readonly string[] | null,
  tools: readonly TaskTool[],
): readonly UseLimit[] {
  if (actions === null) {
    return [];
  }

  const bringers = new Set(tools.flatMap((tool) => tool.broughtBy ?? []));

  return [...bringers].flatMap((type) => {
    const brought = tools.filter((tool) => tool.broughtBy === type);

    const given = actions.filter((action) =>
      brought.some((tool) => isCovered([action], tool.operation)),
    );

    return given.length === 0 ? [] : [{ type, in: given }];
  });
}

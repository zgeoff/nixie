import type { ActionRecord } from '../../../system/activity/types.ts';
import type { TimelineAction } from '../../../system/modules/types.ts';
import type { PlacedTool, Turn } from './types.ts';

export function collectPlacedTools(
  turn: Turn,
  actions: ReadonlyMap<string, ActionRecord>,
  changes?: ReadonlyMap<string, TimelineAction>,
): PlacedTool[] {
  return turn.tools.map((tool) => ({
    name: tool.name,
    outcome: tool.outcome,
    actionID: tool.actionID,
    record: tool.actionID === null ? null : (actions.get(tool.actionID) ?? null),
    ...(changes === undefined || tool.actionID === null
      ? {}
      : { change: changes.get(tool.actionID) }),
  }));
}

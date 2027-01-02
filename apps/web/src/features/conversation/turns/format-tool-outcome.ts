import { describeToolOutcome } from '../../../system/activity/describe-tool-outcome.ts';
import { formatActionRecord } from '../../../system/activity/format-action-record.ts';
import type { PlacedTool } from './types.ts';

// What one tool worked on and how it ended. The record knows how it ended since, such as once you
// answered its card, and the turn knows only how it ended then.
export function formatToolOutcome(tool: PlacedTool): string {
  if (tool.record !== null) {
    return formatActionRecord(tool.record, '', new Map()).what;
  }

  return `${tool.name} → ${describeToolOutcome(tool.outcome)}`;
}

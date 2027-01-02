import type { Tone } from '@heynixie/design-system';
import { match } from 'ts-pattern';
import { pickActionTone } from '../../../system/activity/pick-action-tone.ts';
import type { ActionRecord } from '../../../system/activity/types.ts';

interface ToolEnd {
  // null while it runs
  readonly outcome: string | null;
  readonly record: Pick<ActionRecord, 'result' | 'sends'> | null;
}

// How much a tool of a reply asks of you, as pickActionTone says of an action. The record knows how it
// ended since, and the turn knows only how it ended then.
export function pickToolTone(tool: ToolEnd): Tone {
  if (tool.record !== null) {
    return pickActionTone(tool.record);
  }

  return match(tool.outcome)
    .with(null, () => 'sky' as const)
    .with('asked', () => 'pink' as const)
    .with('done', 'sent', 'sending', 'withdrawn', 'revoked', () => 'plain' as const)
    .otherwise(() => 'yellow' as const);
}

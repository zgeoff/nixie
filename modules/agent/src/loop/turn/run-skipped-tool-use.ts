import type { ToolUseRef } from '../state/types.ts';
import type { TurnStop } from './pick-step.ts';
import type { Moved, StepRun } from './types.ts';
import { writeToolUseText } from './write-tool-use-text.ts';

const SKIPPED_TOOL_USE_TEXTS: Readonly<Record<TurnStop, string>> = {
  interrupt: 'This call did not run: the owner interrupted the turn.',
  limit: 'This call did not run: the turn reached its limit.',
};

export function runSkippedToolUse(
  run: StepRun,
  turnID: string,
  ref: ToolUseRef,
  reason: TurnStop,
): Promise<Moved> {
  return writeToolUseText(run, turnID, ref, {
    outcome: 'interrupted',
    text: SKIPPED_TOOL_USE_TEXTS[reason],
  });
}

import { match } from 'ts-pattern';
import type { ToolUseRef } from '../state/types.ts';
import type { TurnStop } from './pick-step.ts';
import type { Moved, StepRun } from './types.ts';
import { writeToolUseText } from './write-tool-use-text.ts';

export function runSkippedToolUse(
  run: StepRun,
  turnID: string,
  ref: ToolUseRef,
  reason: TurnStop,
): Promise<Moved> {
  return writeToolUseText(run, turnID, ref, {
    outcome: 'interrupted',
    text: pickSkippedText(reason, run.runtime.ownerName),
  });
}

function pickSkippedText(reason: TurnStop, ownerName: string): string {
  return match(reason)
    .with('interrupt', () => `This call did not run: ${ownerName} interrupted the turn.`)
    .with('limit', () => 'This call did not run: the turn reached its limit.')
    .exhaustive();
}

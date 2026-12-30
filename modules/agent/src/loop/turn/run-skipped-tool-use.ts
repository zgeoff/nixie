import type { ToolUseRef } from '../state/types.ts';
import type { Moved, StepRun } from './types.ts';
import { writeToolUseText } from './write-tool-use-text.ts';

export function runSkippedToolUse(run: StepRun, turnID: string, ref: ToolUseRef): Promise<Moved> {
  return writeToolUseText(run, turnID, ref, {
    outcome: 'interrupted',
    text: `This call did not run: ${run.runtime.ownerName} interrupted the turn.`,
  });
}

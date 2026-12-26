import { LOOP_KINDS } from '../constants.ts';
import type { ToolUseRef } from '../state/types.ts';
import { sendToolUseEnded } from './send-tool-use-ended.ts';
import type { Moved, StepRun } from './types.ts';
import { writeLoopEvent } from './write-loop-event.ts';

interface ToolUseText {
  readonly outcome: 'interrupted' | 'unknown';
  readonly text: string;
}

// Ends a tool use with words of the loop's own, since it has no result.
export async function writeToolUseText(
  run: StepRun,
  turnID: string,
  ref: ToolUseRef,
  ended: ToolUseText,
): Promise<Moved> {
  await writeLoopEvent(run, LOOP_KINDS.toolUseEnded, {
    clear: { turnID, toolUseID: ref.id, outcome: ended.outcome },
    copies: [],
    payload: { text: ended.text, isError: true },
  });

  sendToolUseEnded(run, turnID, ref, ended.outcome);

  return 'continue';
}

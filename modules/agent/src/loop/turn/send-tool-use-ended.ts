import type { ToolUseRef } from '../state/types.ts';
import type { ToolUseOutcome } from '../types.ts';
import { sendUpdate } from './send-update.ts';
import type { StepRun } from './types.ts';

export function sendToolUseEnded(
  run: StepRun,
  turnID: string,
  ref: ToolUseRef,
  outcome: ToolUseOutcome,
): void {
  sendUpdate(run.runtime, {
    kind: 'call-ended',
    threadID: run.thread.threadID,
    turnID,
    name: ref.name,
    outcome,
  });
}

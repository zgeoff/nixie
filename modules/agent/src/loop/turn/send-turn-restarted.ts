import { sendUpdate } from './send-update.ts';
import type { StepRun } from './types.ts';

// Tells whoever follows the thread that its turn starts over, so a page drops the words that a
// request streamed before a forget cut it.
export function sendTurnRestarted(run: Pick<StepRun, 'runtime' | 'thread'>, turnID: string): void {
  sendUpdate(run.runtime, { kind: 'turn-started', threadID: run.thread.threadID, turnID });
}

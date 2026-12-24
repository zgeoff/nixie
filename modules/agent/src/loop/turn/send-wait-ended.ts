import { sendUpdate } from './send-update.ts';
import type { StepRun } from './types.ts';

// Tells whoever follows the thread that its turn waits for nothing any more, once, when it did.
export function sendWaitEnded(run: Pick<StepRun, 'runtime' | 'thread'>): void {
  const threadID = run.thread.threadID;
  const known = run.thread.step.knownTurns.get(threadID);

  if (known === undefined || (known.retryAtMs === null && known.waitsFor === null)) {
    return;
  }

  known.retryAtMs = null;
  known.waitsFor = null;

  sendUpdate(run.runtime, { kind: 'retry-wait-ended', threadID, turnID: known.turnID });
}

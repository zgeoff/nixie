import type { ModelWait } from '../types.ts';
import { sendUpdate } from './send-update.ts';
import type { StepRun } from './types.ts';

// Tells whoever follows the thread what its turn waits for before it can reach a model, once for
// each reason.
export function sendModelWait(run: Pick<StepRun, 'runtime' | 'thread'>, waitsFor: ModelWait): void {
  const threadID = run.thread.threadID;
  const known = run.thread.step.knownTurns.get(threadID);

  if (known === undefined || (known.waitsFor !== null && isSameWait(known.waitsFor, waitsFor))) {
    return;
  }

  known.waitsFor = waitsFor;
  known.retryAtMs = null;

  sendUpdate(run.runtime, { kind: 'model-wait', threadID, turnID: known.turnID, waitsFor });
}

function isSameWait(left: ModelWait, right: ModelWait): boolean {
  return left.kind === right.kind && pickText(left) === pickText(right);
}

function pickText(wait: ModelWait): string | null {
  return wait.kind === 'sandbox-host' ? null : wait.text;
}

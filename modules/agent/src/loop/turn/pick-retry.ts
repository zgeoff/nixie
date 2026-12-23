import { DEFAULT_LOOP_SETTINGS } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { ModelRetry } from '../types.ts';
import { collectOpenTurn, pickStep } from './pick-step.ts';

// Why the thread's open turn waits to try its model again, and when it does, or null when it doesn't.
export function pickRetry(records: readonly LoopRecord[], nowMs: number): ModelRetry | null {
  const turn = collectOpenTurn(records)?.records ?? [];
  const opening = turn.find((record) => record.kind === 'input');
  const scopeID = opening?.kind === 'input' ? (opening.scopeID ?? null) : null;

  const step = pickStep(records, {
    settings: DEFAULT_LOOP_SETTINGS,
    hasContext: false,
    isLasting: scopeID === null,
    newMessageID: null,
    requestLimit: null,
    scopeID,
    nowMs,

    // Whatever opens the transcript comes after the wait.
    model: null,
    provider: null,
    connectedSeq: null,
    digest: null,
    pictureLimit: null,
  });

  const failed = turn.findLast((record) => record.kind === 'request-ended');

  return step.kind === 'wait' && failed?.kind === 'request-ended' && failed.error !== null
    ? { reason: failed.error, nextAtMs: step.untilMs }
    : null;
}

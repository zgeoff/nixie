import { DEFAULT_LOOP_SETTINGS } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { ModelRetry } from '../types.ts';
import { collectOpenTurn, pickStep } from './pick-step.ts';
import type { KnownTurn } from './types.ts';

// Why the thread's open turn waits to try its model again, and when it does, or null when it doesn't.
// What this process knows of the turn comes first, because the records don't say which provider the
// turn goes to next. A wait it met after a restart is at 0, so the records tell that one.
export function pickRetry(
  records: readonly LoopRecord[],
  nowMs: number,
  known: Pick<KnownTurn, 'turnID' | 'retry'> | null,
): ModelRetry | null {
  const open = collectOpenTurn(records);
  const turn = open?.records ?? [];

  if (known !== null && known.turnID === open?.turnID && known.retry?.nextAtMs !== 0) {
    return known.retry !== null && known.retry.nextAtMs > nowMs ? known.retry : null;
  }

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

  return step.kind === 'wait' ? { reason: step.reason, nextAtMs: step.untilMs } : null;
}

import type { LoopRecord } from '../state/types.ts';
import type { StepFacts } from './pick-step.ts';

// The first refused key asks for the model again at once, because the user may have connected a new
// one since the request began. Refusals of that key in a row then wait a little longer each time, so a thread
// whose feature marks no refusal never sends without a pause.
export function findRefusedUntilMs(turn: readonly LoopRecord[], facts: StepFacts): number | null {
  const ends = turn.filter(
    (record) => record.kind === 'request-ended' || record.kind === 'message',
  );

  const lastOther = ends.findLastIndex(
    (record) => record.kind !== 'request-ended' || record.error !== 'auth',
  );

  const refusals = ends.slice(lastOther + 1).filter((end) => isKeyInUse(turn, end, facts));
  const last = refusals.at(-1);

  if (last === undefined || refusals.length < 2) {
    return null;
  }

  const settings = facts.settings;
  const delayMs = settings.minRecheckMs * 2 ** (refusals.length - 2);

  return last.atMs + Math.min(delayMs, settings.maxRetryDelayMs);
}

// Whether the request went out with the key the model has now: to its provider, since the last connect.
function isKeyInUse(turn: readonly LoopRecord[], end: LoopRecord, facts: StepFacts): boolean {
  const started = turn.find(
    (record) =>
      record.kind === 'request-started' &&
      end.kind === 'request-ended' &&
      record.requestID === end.requestID,
  );

  return (
    started?.kind === 'request-started' &&
    (facts.provider === null || started.choice.provider === facts.provider) &&
    started.seq > (facts.connectedSeq ?? 0)
  );
}

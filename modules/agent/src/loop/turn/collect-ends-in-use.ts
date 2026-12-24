import type { LoopRecord } from '../state/types.ts';
import type { StepFacts } from './pick-step.ts';

// The ends whose requests went out with the key the model has now: to its provider, since the last
// connect. No other failure holds the next request back.
export function collectEndsInUse(
  turn: readonly LoopRecord[],
  ends: readonly LoopRecord[],
  facts: Pick<StepFacts, 'provider' | 'connectedSeq'>,
): readonly LoopRecord[] {
  const requestIDs = new Set(
    turn.flatMap((record) =>
      record.kind === 'request-started' &&
      (facts.provider === null || record.choice.provider === facts.provider) &&
      record.seq > (facts.connectedSeq ?? 0)
        ? [record.requestID]
        : [],
    ),
  );

  return ends.filter((end) => end.kind === 'request-ended' && requestIDs.has(end.requestID));
}

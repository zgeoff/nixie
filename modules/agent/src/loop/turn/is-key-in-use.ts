import type { LoopRecord } from '../state/types.ts';
import type { StepFacts } from './pick-step.ts';

// Whether the request went out with the key the model has now: to its provider, since the last connect.
export function isKeyInUse(
  turn: readonly LoopRecord[],
  end: LoopRecord,
  facts: Pick<StepFacts, 'provider' | 'connectedSeq'>,
): boolean {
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

import type { LoopRecord } from '../state/types.ts';
import type { RefusalFacts } from './find-refused-until-ms.ts';
import { findRequestStart } from './find-request-start.ts';

// The ends whose requests went to the provider and the connection that the next one uses, because a
// failure holds up no request elsewhere.
export function collectEndsHere(
  turn: readonly LoopRecord[],
  ends: readonly LoopRecord[],
  sendsOn: RefusalFacts['sendsOn'],
): readonly LoopRecord[] {
  return ends.filter((end) => {
    const start = findRequestStart(turn, end);

    return (
      start === null ||
      sendsOn === null ||
      (start.choice.provider === sendsOn.choice.provider &&
        (start.connectedBy ?? null) === sendsOn.connectedBy)
    );
  });
}

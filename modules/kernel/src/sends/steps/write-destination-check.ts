import { withWriteSkippingWait } from '../../act/with-write-skipping-wait.ts';
import type { Destination, DestinationRuling } from '../../types.ts';
import type { SendsDeps } from '../types.ts';
import { readSendRow } from './read-send-row.ts';
import type { ClaimedAttempt } from './write-claim.ts';

// Asks the policy whether a running attempt may contact a place it found, and records the ruling.
// The user approved the action before anyone knew of this place, so the check carries no answer. A
// fault throws into the attempt, whose outcome is then unknown.
export async function writeDestinationCheck(
  deps: SendsDeps,
  claim: ClaimedAttempt,
  destination: Destination,
): Promise<DestinationRuling> {
  const ruling = await withWriteSkippingWait(deps, async (ktx, marks) => {
    const row = await readSendRow(ktx, claim.sendID);

    if (row?.state !== 'attempting' || row.attempts !== claim.attempt) {
      throw new Error(`a destination check ran after a send attempt of ${claim.feature} ended`);
    }

    return deps.parts().actions.checkPolicy(ktx, {
      actionID: claim.actionID,
      marks,
      destination,
      check: {
        kind: 'attempt',
        sendID: claim.sendID,
        attempt: claim.attempt,
        answeredAtMs: null,
      },
    });
  });

  // The action was forgotten while the attempt was out, so nothing can allow another place.
  return ruling.kind === 'unusable-input'
    ? { kind: 'deny', reason: ruling.reason }
    : { kind: ruling.kind, reason: ruling.reason.text };
}

import { withWriteSkippingWait } from '../../act/with-write-skipping-wait.ts';
import type { Destination, DestinationRuling } from '../../types.ts';
import type { SendsDeps } from '../types.ts';
import { readSendRow } from './read-send-row.ts';
import type { ClaimedAttempt } from './write-claim.ts';

// Asks the policy whether a running attempt may contact a place it found, and records the ruling
// with the action. The user approved the action before anyone knew of this place, so the check
// carries no answer, and the policy rules on the place as if nobody had been asked.
export async function writeDestinationCheck(
  deps: SendsDeps,
  claim: ClaimedAttempt,
  destination: Destination,
): Promise<DestinationRuling> {
  const ruling = await withWriteSkippingWait(deps, async (ktx, marks) => {
    const row = await readSendRow(ktx, claim.sendID);

    if (row?.state !== 'attempting' || row.attempts !== claim.attempt) {
      throw new Error(
        `a destination check ran after a send attempt of ${claim.installed.feature} ended`,
      );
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

  return { kind: ruling.kind, reason: ruling.reason.text };
}

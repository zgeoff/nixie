import { withWriteSkippingWait } from '../../act/with-write-skipping-wait.ts';
import { readActorHold } from '../../holds/read-actor-hold.ts';
import { parseFoundPlace } from '../../places/parse-found-place.ts';
import type { ContactPlace, Destination, DestinationRuling } from '../../types.ts';
import type { SendsDeps } from '../types.ts';
import { readSendRow } from './read-send-row.ts';
import { readStanding } from './read-standing.ts';
import type { ClaimedAttempt } from './write-claim.ts';

export interface CheckedDestination {
  readonly ruling: DestinationRuling;

  // Where the attempt may go from now on, which is nowhere new unless the rules allowed it.
  readonly allowed: readonly ContactPlace[];
}

// Asks the policy whether a running attempt may contact a place it found, and records the ruling.
// The user approved the action before anyone knew of this place, so the check carries no answer. A
// fault throws into the attempt, whose outcome is then unknown.
export async function writeDestinationCheck(
  deps: SendsDeps,
  claim: ClaimedAttempt,
  written: string | Destination,
): Promise<CheckedDestination> {
  const parsed = parseFoundPlace(written);

  if (parsed.kind === 'invalid') {
    return buildDenial(parsed.reason);
  }

  const found = parsed.found;

  const checked = await withWriteSkippingWait(deps, async (ktx, marks) => {
    const row = await readSendRow(ktx, claim.sendID);

    if (row?.state !== 'attempting' || row.attempts !== claim.attempt) {
      throw new Error(`a destination check ran after a send attempt of ${claim.feature} ended`);
    }

    const standing = await readStanding(ktx, deps, row);

    // The start of this attempt cleared an older "Send it again", so only its own passes a stop.
    if (standing.isStoppedSinceRetry) {
      return 'stopped';
    }

    const action = await deps.parts().actions.readActionFacts(ktx, claim.actionID);

    const unbound = action === null ? null : await readActorHold(ktx, deps.context, action);

    if (unbound !== null) {
      return 'unbound';
    }

    return deps.parts().actions.checkPolicy(ktx, {
      actionID: claim.actionID,
      marks,
      found,
      check: {
        kind: 'attempt',
        sendID: claim.sendID,
        attempt: claim.attempt,
        answeredSeq: null,
      },
    });
  });

  if (checked === 'stopped') {
    return buildDenial('the work was stopped, so it goes to no new place');
  }

  if (checked === 'unbound') {
    return buildDenial("nixie can't resolve who asked for it, so it goes to no new place");
  }

  // Such as an action forgotten while the attempt was out, so nothing can allow another place.
  if (checked.kind !== 'ruled') {
    return buildDenial(checked.reason);
  }

  return {
    ruling: { kind: checked.ruling.kind, reason: checked.ruling.reason.text },
    allowed: checked.ruling.kind === 'allow' ? found.contacts : [],
  };
}

function buildDenial(reason: string): CheckedDestination {
  return { ruling: { kind: 'deny', reason }, allowed: [] };
}

import { nameLog } from '@heynixie/logger';
import { attemptsOut } from '../../network/attempts-out.ts';
import { buildFeatureNetwork } from '../../network/build-feature-network.ts';
import { createNetworkPass } from '../../network/create-network-pass.ts';
import { withHeardReplies } from '../../network/with-heard-replies.ts';
import type { AttemptContext, ContactPlace } from '../../types.ts';
import type { ClaimedAttempt } from '../steps/write-claim.ts';
import { writeDestinationCheck } from '../steps/write-destination-check.ts';
import type { AttemptResult, SendsDeps } from '../types.ts';
import { runSendAttempt } from './run-send-attempt.ts';
import { runWithinLimit } from './run-within-limit.ts';

// Runs an attempt that the rules allowed, with a network that reaches the places they allowed it and
// ends with it.
export function runClaimedAttempt(
  deps: SendsDeps,
  claim: ClaimedAttempt,
  signal: AbortSignal,
): Promise<AttemptResult<unknown>> {
  return runWithinLimit<AttemptResult<unknown>>(
    deps,
    {
      feature: claim.feature,
      limitMs: claim.send.timeLimitMs,
      signal,
      late: { kind: 'unknown', reason: 'it took longer than its time limit' },
    },
    (access) => {
      // An action that may contact any site has no request of its own.
      const contacts = claim.contacts === 'any' ? [] : claim.contacts;
      const pass = createNetworkPass(contacts, access.signal);
      const work = buildFeatureNetwork(deps.context.network, pass);
      const found: ContactPlace[] = [];

      const context: AttemptContext = {
        action: claim.origin,
        key: claim.key,
        attempt: claim.attempt,
        times: claim.times,
        given: claim.given,
        signal: access.signal,
        log: nameLog(deps.context.writeLine, claim.feature),
        destinations: claim.destinations,
        network: withHeardReplies(work.network, access.noteHeard),
        read: access.read,
        write: access.write,
        checkDestination: (place) =>
          access.refuseLate(async () => {
            const checked = await writeDestinationCheck(deps, claim, place);

            for (const allowed of checked.allowed) {
              found.push(allowed);
              pass.allow(allowed);
            }

            return checked.ruling;
          }),
      };

      attemptsOut.set(context, {
        actionID: claim.actionID,
        destinations: claim.destinations,
        readContacts: () => (claim.contacts === 'any' ? 'any' : [...claim.contacts, ...found]),
        signal: access.signal,
      });

      return runSendAttempt(claim.send, claim.intent, context, {
        hasLeft: pass.hasLeft,
        hasThrown: work.hasThrown,
      });
    },
  );
}

import type { Policy } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import type { ChatKit } from '../types.ts';

// Refuses each try of a send that the user stopped, in front of the distribution's policy, which the
// kernel asks before every try. A send of other work goes on, whatever a stop named.
export function makePolicyGuard(kit: ChatKit): (policy: Policy) => Policy {
  return (policy) =>
    kit.policy(async (input, tx) => {
      if (
        input.check.kind === 'attempt' &&
        findAskingThread(input.cause) === CONVERSATION_THREAD_ID
      ) {
        const stopped = await tx.db
          .selectFrom('conversation_stopped')
          .select('send_id')
          .where('send_id', '=', input.check.sendID)
          .executeTakeFirst();

        if (stopped !== undefined) {
          return {
            kind: 'deny',
            reason: { text: 'You stopped the turn before it went.', credits: [] },
          };
        }
      }

      return policy(tx.wired, input);
    });
}

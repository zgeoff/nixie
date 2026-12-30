import type { Policy, ReadTx } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { readParticipation } from '../../ordinary/read-participation.ts';
import type { ChatKit, ChatScope } from '../types.ts';

// Refuses each try of a send that the user stopped, in front of the distribution's policy, which the
// kernel asks before every try. A send of other work goes on, whatever a stop named.
export function makePolicyGuard(kit: ChatKit): (policy: Policy) => Policy {
  return (policy) =>
    kit.policy(async (input, tx) => {
      if (input.check.kind === 'attempt') {
        const stopped = await tx.db
          .selectFrom('conversation_stopped')
          .select('send_id')
          .where('send_id', '=', input.check.sendID)
          .executeTakeFirst();

        if (stopped !== undefined) {
          const isAskedHere = await readIsAskedHere(tx, findAskingThread(input.cause));

          if (isAskedHere) {
            return {
              kind: 'deny',
              reason: { text: 'The queued send was cancelled.', credits: [] },
            };
          }
        }
      }

      return policy(tx.wired, input);
    });
}

// An agent that left since counts too, because its send may still wait.
async function readIsAskedHere(tx: ReadTx<ChatScope>, inboxID: string | null): Promise<boolean> {
  if (inboxID === CONVERSATION_THREAD_ID) {
    return true;
  }

  if (inboxID === null) {
    return false;
  }

  const participation = await readParticipation(tx, inboxID, 'historical');

  return participation?.threadID === CONVERSATION_THREAD_ID;
}

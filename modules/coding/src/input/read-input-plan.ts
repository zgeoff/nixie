import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import type { CodingRefusal } from '../refusals/coding-refusal.ts';
import { pickFollowedRefusal } from '../refusals/pick-followed-refusal.ts';
import { readSession } from '../state/read-session.ts';
import type { CodingScope } from '../types.ts';
import type { InputIntent } from './input-intent.ts';

type InputPlan =
  | { readonly kind: 'send'; readonly intent: Omit<InputIntent, 'wordsID'> }
  | { readonly kind: 'refused'; readonly refusal: CodingRefusal };

// What a steer or a message would send, or why it can't go to the session as nixie has it.
export async function readInputPlan(
  tx: ReadTx<CodingScope> & { readonly action: Pick<ActionOrigin, 'cause'> },
  codingID: string,
): Promise<InputPlan> {
  const session = await readSession(tx, codingID);

  const refusal = pickFollowedRefusal(session);

  if (refusal !== null || session === null || session.external_id === null) {
    return { kind: 'refused', refusal: refusal ?? { kind: 'not-followed' } };
  }

  return {
    kind: 'send',
    intent: {
      codingID,
      externalID: session.external_id,
      threadID: findAskingThread(tx.action.cause),
    },
  };
}

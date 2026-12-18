import { toTagged } from '@zgeoff/std';
import type { KernelWriteTx } from '../../kernel-parts.ts';
import { QUESTION_SCHEMAS } from '../../questions/question-schemas.ts';
import type { ActionID, Ruling, SendID } from '../../types.ts';
import { attemptChoices } from '../constants.ts';
import type { SendRow, SendsDeps } from '../types.ts';
import { readQuestionDescription } from './read-question-description.ts';

export interface HeldAttempt {
  readonly attempt: number;
  readonly isRefusal: boolean;
  readonly reason: Ruling['reason'];
  readonly expiresAtMs: number | null;
}

// Puts the send back to the user. An approval queues it again, and a rejection abandons it.
export async function writeSendHeld(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  held: HeldAttempt,
): Promise<void> {
  const actionID = toTagged<ActionID>(row.action_id);

  await deps.parts().questions.raise(ktx, {
    actionID,
    reason: { kind: 'ruling', reason: held.reason, sendID: toTagged<SendID>(row.send_id) },
    choices: attemptChoices,
    description: await readQuestionDescription(ktx, deps, actionID),
    expiry: { operationAtMs: null, policyAtMs: held.expiresAtMs },
    ...(row.uses === null ? {} : { uses: QUESTION_SCHEMAS.uses.parse(JSON.parse(row.uses)) }),
  });

  await ktx.append({
    kind: 'kernel.send-held',
    subject: { type: 'kernel.send', id: row.send_id },
    clear: { attempt: held.attempt, isRefusal: held.isRefusal },
  });
}

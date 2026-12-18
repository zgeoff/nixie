import { toTagged } from '@zgeoff/std';
import type { HeldAsk } from '../../authoring/send-held-error.ts';
import type { KernelWriteTx } from '../../kernel-parts.ts';
import { QUESTION_SCHEMAS } from '../../questions/question-schemas.ts';
import type { ActionID, Question, Ruling, SendID } from '../../types.ts';
import { askChoices, attemptChoices } from '../constants.ts';
import type { SendRow, SendsDeps } from '../types.ts';
import { readQuestionDescription } from './read-question-description.ts';

export interface HeldAttempt {
  readonly attempt: number;
  readonly isRefusal: boolean;
  readonly reason: Ruling['reason'];
  readonly expiresAtMs: number | null;
  readonly ask: HeldAsk | null;
}

// Puts the send back to the user. An approval queues it again, and a rejection abandons it.
export async function writeSendHeld(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  held: HeldAttempt,
): Promise<void> {
  const actionID = toTagged<ActionID>(row.action_id);

  const drawn = await readQuestionDescription(ktx, deps, actionID);

  await deps.parts().questions.raise(ktx, {
    actionID,
    reason: { kind: 'ruling', reason: held.reason, sendID: toTagged<SendID>(row.send_id) },
    choices: held.ask === null ? attemptChoices : askChoices,
    description:
      held.ask === null
        ? drawn
        : buildAskDescription(drawn, held.ask, `${row.send_id}/${held.attempt}`),
    expiry: { operationAtMs: null, policyAtMs: held.expiresAtMs },
    ...(row.uses === null ? {} : { uses: QUESTION_SCHEMAS.uses.parse(JSON.parse(row.uses)) }),
  });

  await ktx.append({
    kind: 'kernel.send-held',
    subject: { type: 'kernel.send', id: row.send_id },
    clear: { attempt: held.attempt, isRefusal: held.isRefusal },
  });
}

// The card says what the action is, then what the attempt needs. Nothing redraws it while it waits.
function buildAskDescription(
  drawn: Question['description'],
  ask: HeldAsk,
  version: string,
): Question['description'] {
  return drawn.kind === 'failed'
    ? drawn
    : {
        kind: 'drawn',
        value: { sentence: drawn.value.sentence, fields: ask.fields, approveLabel: 'Answer' },
        version,
      };
}

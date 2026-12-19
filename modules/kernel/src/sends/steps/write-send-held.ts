import { toTagged } from '@zgeoff/std';
import type { KernelWriteTx, QuestionDraft } from '../../kernel-parts.ts';
import type { ActionID, DescriptionField, Question, Ruling, SendID } from '../../types.ts';
import { askChoices, attemptChoices } from '../constants.ts';
import type { SendRow, SendsDeps } from '../types.ts';
import { readQuestionDescription } from './read-question-description.ts';

// The rules asked before an attempt, or an attempt asked the user with NeedsUserError.
export type HeldAttempt =
  | {
      readonly kind: 'ruling';
      readonly attempt: number;
      readonly reason: Ruling['reason'];
      readonly expiresAtMs: number | null;
    }
  | {
      readonly kind: 'asked';
      readonly attempt: number;
      readonly sentence: string;
      readonly fields: readonly DescriptionField[];
    };

// Puts the send back to the user. An approval queues it again, and a rejection abandons it.
export async function writeSendHeld(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  held: HeldAttempt,
): Promise<void> {
  const actionID = toTagged<ActionID>(row.action_id);
  const sendID = toTagged<SendID>(row.send_id);

  const draft: QuestionDraft =
    held.kind === 'ruling'
      ? {
          actionID,
          reason: { kind: 'ruling', reason: held.reason, sendID },
          choices: attemptChoices,
          description: await readQuestionDescription(ktx, deps, actionID),
          expiry: { operationAtMs: null, policyAtMs: held.expiresAtMs },
        }
      : {
          actionID,
          reason: { kind: 'ruling', reason: { text: held.sentence, credits: [] }, sendID },
          choices: askChoices,
          description: buildAskedDescription(row, held),
          expiry: { operationAtMs: null, policyAtMs: null },
        };

  await deps.parts().questions.raise(ktx, draft);

  await ktx.append({
    kind: 'kernel.send-held',
    subject: { type: 'kernel.send', id: row.send_id },
    clear: { attempt: held.attempt, isRefusal: held.kind === 'asked' },
  });
}

// The card shows what the attempt asked, and nothing redraws it while it waits, so each attempt's
// question has a version of its own.
function buildAskedDescription(
  row: SendRow,
  asked: Extract<HeldAttempt, { kind: 'asked' }>,
): Question['description'] {
  return {
    kind: 'drawn',
    value: { sentence: asked.sentence, fields: asked.fields },
    version: `${row.send_id}/${asked.attempt}`,
  };
}

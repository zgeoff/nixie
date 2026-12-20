import { toTagged } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { KernelWriteTx, QuestionDraft } from '../../kernel-parts.ts';
import type { ActionID, DescriptionField, Question, Ruling, SendID } from '../../types.ts';
import { askChoices, attemptChoices, refusedSendChoices } from '../constants.ts';
import { parseSendUses } from '../parse-send-uses.ts';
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
    }

  // The service turned down the last scheduled try, so nothing went out and the user decides.
  | {
      readonly kind: 'refused';
      readonly attempt: number;

      // the attempts the service turned down, this one included
      readonly refusals: number;
      readonly refusal: string;
    };

// Puts the send back to the user. An approval or a try again queues it again, a rejection abandons
// it, and dropping a refused send fails it.
export async function writeSendHeld(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  held: HeldAttempt,
): Promise<void> {
  const actionID = toTagged<ActionID>(row.action_id);
  const sendID = toTagged<SendID>(row.send_id);

  // The attempt's words come from a feature or a service, so known secrets are cut before the card
  // and the log keep them.
  const scrubbed = scrubHeld(held, ktx.scrubText);

  const draft = await match(scrubbed)
    .returnType<Promise<QuestionDraft> | QuestionDraft>()
    .with({ kind: 'ruling' }, async (ruling) => ({
      actionID,
      reason: { kind: 'ruling', reason: ruling.reason, sendID },
      choices: attemptChoices,
      description: await readQuestionDescription(ktx, deps, actionID),
      expiry: { operationAtMs: null, policyAtMs: ruling.expiresAtMs },
    }))
    .with({ kind: 'asked' }, (asked) => ({
      actionID,
      reason: { kind: 'ruling', reason: { text: asked.sentence, credits: [] }, sendID },
      choices: askChoices,
      description: buildAskedDescription(row, asked),
      expiry: { operationAtMs: null, policyAtMs: null },
    }))
    .with({ kind: 'refused' }, async (refused) => ({
      actionID,
      reason: {
        kind: 'refused-send',
        sendID,
        refusals: refused.refusals,
        refusal: refused.refusal,
      },
      choices: refusedSendChoices,
      description: await readQuestionDescription(ktx, deps, actionID),
      expiry: { operationAtMs: null, policyAtMs: null },
    }))
    .exhaustive();

  await deps.parts().questions.raise(ktx, { ...draft, uses: parseSendUses(row) });

  // An attempt that asked or was refused changed nothing at the service, so it counts as a refusal.
  await ktx.append({
    kind: 'kernel.send-held',
    subject: { type: 'kernel.send', id: row.send_id },
    clear:
      held.kind === 'refused'
        ? { attempt: held.attempt, isRefusal: true, isLastRefusal: true }
        : { attempt: held.attempt, isRefusal: held.kind === 'asked' },
  });
}

function scrubHeld(held: HeldAttempt, scrubText: KernelWriteTx['scrubText']): HeldAttempt {
  return match(held)
    .returnType<HeldAttempt>()
    .with({ kind: 'ruling' }, (ruling) => ruling)
    .with({ kind: 'asked' }, (asked) => ({ ...asked, sentence: scrubText(asked.sentence) }))
    .with({ kind: 'refused' }, (refused) => ({ ...refused, refusal: scrubText(refused.refusal) }))
    .exhaustive();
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

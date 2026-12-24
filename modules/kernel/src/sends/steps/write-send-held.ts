import { toTagged } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { KernelWriteTx } from '../../kernel-parts.ts';
import type { QuestionDraft } from '../../questions/types.ts';
import type { ActionID, DescriptionField, Question, Ruling, SendID } from '../../types.ts';
import { askChoices, attemptChoices } from '../constants.ts';
import { parseSendUses } from '../parse-send-uses.ts';
import type { SendRow, SendsDeps } from '../types.ts';
import { readQuestionCard } from './read-question-card.ts';
import { scrubField } from './scrub-field.ts';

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
      readonly mayHaveChanged: boolean;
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

  // The attempt's words come from a feature or a service, so known secrets are cut before the card
  // and the log keep them.
  const scrubbed = scrubHeld(held, ktx.scrubText);

  const draft = await match(scrubbed)
    .returnType<Promise<QuestionDraft> | QuestionDraft>()
    .with({ kind: 'ruling' }, async (ruling) => {
      const card = await readQuestionCard(ktx, deps, actionID);

      return {
        actionID,
        reason: { kind: 'ruling', reason: ruling.reason, sendID },
        choices: attemptChoices,
        description: card.description,
        expiry: { operationAtMs: null, policyAtMs: ruling.expiresAtMs },
        copies: card.reads,
      };
    })
    .with({ kind: 'asked' }, (asked) => ({
      actionID,
      reason: { kind: 'ruling', reason: { text: asked.sentence, credits: [] }, sendID },
      choices: askChoices,
      description: buildAskedDescription(row, asked),
      expiry: { operationAtMs: null, policyAtMs: null },
    }))
    .exhaustive();

  await deps.parts().questions.raise(ktx, { ...draft, uses: parseSendUses(row) });

  await ktx.append({
    kind: 'kernel.send-held',
    subject: { type: 'kernel.send', id: row.send_id },
    clear: {
      attempt: held.attempt,
      isRefusal: held.kind === 'asked',
      ...(held.kind === 'asked' && held.mayHaveChanged ? { mayHaveChanged: true } : {}),
    },
  });
}

function scrubHeld(held: HeldAttempt, scrubText: KernelWriteTx['scrubText']): HeldAttempt {
  return match(held)
    .returnType<HeldAttempt>()
    .with({ kind: 'ruling' }, (ruling) => ruling)
    .with({ kind: 'asked' }, (asked) => ({
      ...asked,
      sentence: scrubText(asked.sentence),
      fields: asked.fields.map((field) => scrubField(field, scrubText)),
    }))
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

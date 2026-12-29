import type { KernelEventDraft, KernelParts, KernelWriteTx } from '../kernel-parts.ts';
import type { ActionResult, WithdrawnBy } from '../types.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';
import type { QuestionRow } from './types.ts';

export type Closing =
  | { readonly kind: 'expired'; readonly source: 'operation' | 'policy' }
  | {
      readonly kind: 'withdrawn';
      readonly by: WithdrawnBy;
      readonly actionAlreadyErased?: boolean;
    };

// A held action settles as expired or withdrawn and its thread hears of it. A send's question goes
// back to sends, which settles the action and tells the thread when the send ends.
export async function closeQuestion(
  ktx: KernelWriteTx,
  parts: KernelParts,
  row: QuestionRow,
  closing: Closing,
): Promise<void> {
  const subject = { type: 'kernel.question', id: row.question_id } as const;

  const event: KernelEventDraft =
    closing.kind === 'expired'
      ? { kind: 'kernel.question-expired', subject, clear: { source: closing.source } }
      : {
          kind: 'kernel.question-withdrawn',
          subject,
          clear: { byJSON: JSON.stringify(closing.by) },
        };

  await ktx.append(event);

  const actionID = QUESTION_SCHEMAS.actionID.parse(row.action_id);

  await parts().actions.dropHeldSecret(ktx, actionID, 'kernel');

  // The word that a put-off question is back would otherwise hold up the word that it closed.
  if (row.later_until_ms !== null) {
    await parts().notices.take(ktx, actionID);
  }

  if (row.send_id !== null) {
    const by = closing.kind === 'withdrawn' ? closing.by : null;

    await parts().sends.onQuestionClosed(
      ktx,
      QUESTION_SCHEMAS.sendID.parse(row.send_id),
      closing.kind,
      by,
    );

    return;
  }

  if (closing.kind === 'withdrawn' && closing.actionAlreadyErased === true) {
    return;
  }

  const result: ActionResult =
    closing.kind === 'expired'
      ? { kind: 'expired', actionID, source: closing.source }
      : { kind: 'withdrawn', actionID, by: closing.by };

  await parts().actions.settle(ktx, actionID, result);

  // Whoever took it back knows already.
  if (closing.kind === 'withdrawn' && closing.by.kind === 'asker') {
    return;
  }

  await parts().notices.notifyLate(ktx, actionID);
}

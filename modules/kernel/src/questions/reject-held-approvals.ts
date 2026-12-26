import type { RejectionRequest } from '../act/types.ts';
import type { KernelParts, KernelWriteTx } from '../kernel-parts.ts';
import { writeClaimedAnswer } from './claim-question.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';

// A held answer to an action can only be an approval. Answers about attempts have a send ID.
// Claiming the card removes its held answer in the same write, before a resume can take it.
export async function rejectHeldApprovals(
  ktx: KernelWriteTx,
  parts: KernelParts,
  request: RejectionRequest,
): Promise<void> {
  const approvals = await ktx.db
    .selectFrom('kernel_held_answers')
    .innerJoin(
      'kernel_questions',
      'kernel_questions.question_id',
      'kernel_held_answers.question_id',
    )
    .innerJoin(
      'kernel_action_causes',
      'kernel_action_causes.action_id',
      'kernel_questions.action_id',
    )
    .select([
      'kernel_questions.question_id',
      'kernel_questions.action_id',
      'kernel_questions.later_until_ms',
    ])
    .where('kernel_action_causes.subject_type', '=', request.cause.type)
    .where('kernel_action_causes.subject_id', '=', request.cause.id)
    .where('kernel_questions.state', '=', 'open')
    .where('kernel_questions.send_id', 'is', null)
    .orderBy('kernel_questions.question_id')
    .execute();

  for (const row of approvals) {
    const actionID = QUESTION_SCHEMAS.actionID.parse(row.action_id);

    const action = await parts().actions.readActionFacts(ktx, actionID);

    // An earlier subject of the same type can be the work that started this one.
    const owner = action?.cause.findLast((item) => item.type === request.cause.type);

    if (owner?.id !== request.cause.id) {
      continue;
    }

    await writeClaimedAnswer(
      ktx,
      parts,
      {
        answer: {
          questionID: QUESTION_SCHEMAS.questionID.parse(row.question_id),
          choice: 'reject',
          seenDescriptionVersion: null,
          note: request.note,
        },
        answerer: {
          actor: { id: request.actorID },
          presence: null,
          cause: request.actionID === null ? [] : [{ type: 'kernel.action', id: request.actionID }],
        },
        input: null,
        heldAtMs: null,
      },
      { row, approved: null },
    );

    // The caller ended the work. This is not a policy choice to learn from.
    await parts().actions.settle(ktx, actionID, {
      kind: 'rejected',
      actionID,
      byActorID: request.actorID,
      note: request.note,
    });

    await parts().notices.notifyLate(ktx, actionID);
  }
}

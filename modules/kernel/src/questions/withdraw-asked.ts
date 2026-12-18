import type { ActionView, KernelParts, KernelWriteTx } from '../kernel-parts.ts';
import type { QuestionID } from '../types.ts';
import { closeQuestion } from './close-question.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';

// Takes a question back for whoever asked it: the same actor, in work of the same cause, so one
// thread can't take back what another asked.
export async function withdrawAsked(
  ktx: KernelWriteTx,
  parts: KernelParts,
  questionID: QuestionID,
  asker: Pick<ActionView, 'actor' | 'cause'>,
): Promise<'withdrawn' | 'closed' | 'not-yours'> {
  const row = await ktx.db
    .selectFrom('kernel_questions')
    .selectAll()
    .where('question_id', '=', questionID)
    .executeTakeFirst();

  if (row === undefined) {
    return 'not-yours';
  }

  const action = await parts().actions.readAction(
    ktx,
    QUESTION_SCHEMAS.actionID.parse(row.action_id),
  );

  const isShared = action?.cause.some((subject) =>
    asker.cause.some((own) => own.type === subject.type && own.id === subject.id),
  );

  // An unknown send asks what happened, which its asker can't know either.
  if (action?.actor.id !== asker.actor.id || isShared !== true || row.reason !== 'ruling') {
    return 'not-yours';
  }

  if (row.state !== 'open') {
    return 'closed';
  }

  await closeQuestion(ktx, parts, row, { kind: 'withdrawn', by: { kind: 'asker' } });

  return 'withdrawn';
}

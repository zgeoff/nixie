import type { KernelParts, KernelReadTx } from '../kernel-parts.ts';
import type { AskedAction, QuestionID } from '../types.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';

// The action behind a question, with the input it holds. null for an unknown question, and for an
// action whose input was forgotten or can't be read, or whose operation has gone.
export async function readAskedAction(
  ktx: KernelReadTx,
  parts: KernelParts,
  questionID: QuestionID,
): Promise<AskedAction | null> {
  const row = await ktx.db
    .selectFrom('kernel_questions')
    .innerJoin('kernel_actions', 'kernel_actions.action_id', 'kernel_questions.action_id')
    .select(['kernel_actions.action_id', 'kernel_actions.operation'])
    .where('question_id', '=', questionID)
    .executeTakeFirst();

  if (row === undefined) {
    return null;
  }

  const actionID = QUESTION_SCHEMAS.actionID.parse(row.action_id);

  const stored = await parts().actions.readInput(ktx, actionID);

  return stored.kind === 'present'
    ? { actionID, operation: row.operation, input: stored.input }
    : null;
}

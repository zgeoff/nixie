import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelParts, KernelReadTx } from '../kernel-parts.ts';
import { isCausedBy } from './decisions/is-caused-by.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';

// The open questions whose held action names the subject in its cause.
export async function readOpenQuestionCount(
  ktx: KernelReadTx,
  parts: KernelParts,
  cause: SubjectRef,
): Promise<number> {
  const rows = await ktx.db
    .selectFrom('kernel_questions')
    .select('action_id')
    .where('state', '=', 'open')
    .execute();

  let count = 0;

  for (const row of rows) {
    const action = await parts().actions.readAction(
      ktx,
      QUESTION_SCHEMAS.actionID.parse(row.action_id),
    );

    if (action !== null && isCausedBy(action.cause, cause)) {
      count += 1;
    }
  }

  return count;
}

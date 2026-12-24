import { parseActInput } from '../act/parse-act-input.ts';
import type { InstalledOperations, KernelParts, KernelReadTx } from '../kernel-parts.ts';
import type { AskedAction, QuestionID } from '../types.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';

interface AskedActionParts {
  readonly parts: KernelParts;
  readonly operations: Pick<InstalledOperations, 'get'>;
}

// The action behind a question, with its input as the operation reads it. null for an unknown question, and for an
// action whose input was forgotten or can't be read, or whose operation has gone.
export async function readAskedAction(
  ktx: KernelReadTx,
  held: AskedActionParts,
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

  const stored = await held.parts().actions.readInput(ktx, actionID);

  const installed = held.operations.get(row.operation);

  if (stored.kind !== 'present' || installed === undefined) {
    return null;
  }

  // The record keeps the input as it was sent, so its reader would check another value than runs.
  const parsed = parseActInput(installed.operation, stored.input);

  return parsed.kind === 'parsed'
    ? { actionID, operation: row.operation, input: parsed.value }
    : null;
}

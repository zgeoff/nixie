import type { KernelParts, KernelWriteTx } from '../kernel-parts.ts';
import { closeQuestion } from './close-question.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';

export type ExpireQuestions = (
  operations: readonly string[],
  select?: (operation: string, input: unknown) => boolean,
) => Promise<void>;

// An attempt whose request might have left still needs its ordinary recovery decision.
export function expireChangedQuestions(tx: KernelWriteTx, parts: KernelParts): ExpireQuestions {
  return async (operations, select) => {
    if (operations.length === 0) {
      return;
    }

    const open = await tx.db
      .selectFrom('kernel_questions as q')
      .innerJoin('kernel_actions as a', 'a.action_id', 'q.action_id')
      .selectAll('q')
      .select('a.operation')
      .where('q.state', '=', 'open')
      .where('q.send_id', 'is', null)
      .where('a.operation', 'in', operations)
      .execute();

    for (const row of open) {
      if (select !== undefined) {
        const id = QUESTION_SCHEMAS.actionID.parse(row.action_id);

        const given = await parts().actions.readInput(tx, id);

        if (given.kind === 'present' && !select(row.operation, given.input)) {
          continue;
        }
      }

      await closeQuestion(tx, parts, row, { kind: 'expired', source: 'operation' });
    }
  };
}

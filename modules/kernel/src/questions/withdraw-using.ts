import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelParts, KernelWriteTx } from '../kernel-parts.ts';
import { closeQuestion } from './close-question.ts';
import { isReplacedBy } from './decisions/is-replaced-by.ts';
import type { Asker } from './decisions/is-replaced-by.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';
import type { QuestionRow, WithdrawalSelection } from './types.ts';

interface Withdrawal {
  readonly asker: Asker | null;
  readonly selection: WithdrawalSelection | undefined;
}

// Withdraws each open question whose action used the subject when it asked, as changed. Under an
// asker, only that asker's questions go.
export async function withdrawUsing(
  ktx: KernelWriteTx,
  parts: KernelParts,
  subject: SubjectRef,
  withdrawal: Withdrawal,
): Promise<number> {
  const rows = await ktx.db
    .selectFrom('kernel_questions')
    .selectAll()
    .where('state', '=', 'open')
    .where('uses', 'is not', null)
    .orderBy('raised_at_ms')
    .orderBy('question_id')
    .execute();

  let withdrawn = 0;
  const asker = withdrawal.asker;
  const selection = withdrawal.selection;

  for (const row of rows) {
    const uses = row.uses === null ? [] : QUESTION_SCHEMAS.uses.parse(JSON.parse(row.uses));

    // Only an asker needs to know who asked, so a change reads no action.
    const action =
      asker === null
        ? null
        : await parts().actions.readActionFacts(
            ktx,
            QUESTION_SCHEMAS.actionID.parse(row.action_id),
          );

    const candidate = {
      reason: row.reason,
      uses,
      actorID: action?.actorID ?? '',
      cause: action?.cause ?? [],
    };

    if (!isReplacedBy(candidate, subject, asker)) {
      continue;
    }

    if (selection !== undefined && !(await readMatches(ktx, parts, row, selection))) {
      continue;
    }

    await closeQuestion(ktx, parts, row, {
      kind: 'withdrawn',
      by: { kind: 'changed', subject: { type: subject.type, id: subject.id } },
    });

    withdrawn += 1;
  }

  return withdrawn;
}

async function readMatches(
  ktx: KernelWriteTx,
  parts: KernelParts,
  row: QuestionRow,
  selection: WithdrawalSelection,
): Promise<boolean> {
  const actions = parts().actions;
  const actionID = QUESTION_SCHEMAS.actionID.parse(row.action_id);

  const action = await actions.readActionFacts(ktx, actionID);

  if (action === null || !action.operation.startsWith(`${selection.feature}.`)) {
    return false;
  }

  const stored = await actions.readInput(ktx, actionID);

  return stored.kind === 'present' && selection.matches(action.operation, stored.input);
}

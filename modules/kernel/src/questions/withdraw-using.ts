import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelParts, KernelWriteTx } from '../kernel-parts.ts';
import { closeQuestion } from './close-question.ts';
import { isReplacedBy } from './decisions/is-replaced-by.ts';
import type { Asker } from './decisions/is-replaced-by.ts';
import type { AskingWork } from './decisions/is-same-work.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';

interface Withdrawer {
  readonly asker: (Asker & AskingWork) | null;
  readonly workTypes: ReadonlySet<string>;
}

// Withdraws each open question whose action used the subject when it asked, as changed. Under an
// asker, only that asker's questions go.
export async function withdrawUsing(
  ktx: KernelWriteTx,
  parts: KernelParts,
  subject: SubjectRef,
  by: Withdrawer,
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

  for (const row of rows) {
    const uses = row.uses === null ? [] : QUESTION_SCHEMAS.uses.parse(JSON.parse(row.uses));

    // Only an asker needs to know who asked, so a change reads no action.
    const action =
      by.asker === null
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

    if (isReplacedBy(candidate, subject, by.asker, by.workTypes)) {
      await closeQuestion(ktx, parts, row, {
        kind: 'withdrawn',
        by: { kind: 'changed', subject: { type: subject.type, id: subject.id } },
      });

      withdrawn += 1;
    }
  }

  return withdrawn;
}

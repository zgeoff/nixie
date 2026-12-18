import type { SubjectRef } from '../core-tier/types.ts';
import type { KernelParts, KernelWriteTx } from '../kernel-parts.ts';
import { closeQuestion } from './close-question.ts';
import { isCausedBy } from './decisions/is-caused-by.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';

// Withdraws each open question whose action used the subject when it asked, which still holds once
// the subject is gone. A question about a send already made
// stays, because what it asks about has happened or not.
export async function withdrawUsing(
  ktx: KernelWriteTx,
  parts: KernelParts,
  subject: SubjectRef,
): Promise<number> {
  const rows = await ktx.db
    .selectFrom('kernel_questions')
    .selectAll()
    .where('state', '=', 'open')
    .where('reason', '=', 'ruling')
    .orderBy('raised_at_ms')
    .execute();

  let withdrawn = 0;

  for (const row of rows) {
    const uses = row.uses === null ? [] : QUESTION_SCHEMAS.uses.parse(JSON.parse(row.uses));

    if (isCausedBy(uses, subject)) {
      await closeQuestion(ktx, parts, row, {
        kind: 'withdrawn',
        by: { kind: 'changed', subject: { type: subject.type, id: subject.id } },
      });

      withdrawn += 1;
    }
  }

  return withdrawn;
}

import { toTagged } from '@zgeoff/std';
import type { KernelContext, KernelParts } from '../kernel-parts.ts';
import { answerQuestion } from '../questions/answer-question.ts';
import { QUESTION_SCHEMAS } from '../questions/question-schemas.ts';
import type { QuestionID } from '../types.ts';
import { ANSWER_KEPT_PAYLOAD } from './constants.ts';
import { readHolds } from './read-holds.ts';

// Gives each kept answer again once nothing holds its work, with the same checks as the first time.
// One that no longer stands, such as for a card that changed, is dropped, and the question waits.
export async function runKeptAnswers(
  context: KernelContext,
  parts: KernelParts,
  write: KernelContext['write'],
): Promise<void> {
  const ready = await context.read(async (ktx) => {
    const rows = await ktx.db
      .selectFrom('kernel_kept_answers')
      .selectAll()
      .orderBy('at_ms')
      .execute();

    const kept = [];

    for (const row of rows) {
      const question = await ktx.db
        .selectFrom('kernel_questions')
        .select(['action_id', 'uses'])
        .where('question_id', '=', row.question_id)
        .executeTakeFirstOrThrow();

      const action = await parts().actions.readAction(ktx, toTagged(question.action_id));

      const uses =
        question.uses === null ? [] : QUESTION_SCHEMAS.uses.parse(JSON.parse(question.uses));

      const holds = await readHolds(ktx, [...(action?.cause ?? []), ...uses]);

      if (holds.length === 0) {
        kept.push({ row, payload: await context.log.readPayload(ktx.tx, row.event_id) });
      }
    }

    return kept;
  });

  for (const entry of ready) {
    const row = entry.row;
    const payload = entry.payload;

    if (payload.kind === 'present') {
      const kept = ANSWER_KEPT_PAYLOAD.parse(payload.payload);

      const result = await answerQuestion(
        { context, parts },
        { actor: kept.actor, presence: kept.presence },
        { ...kept.answer, questionID: toTagged<QuestionID>(row.question_id) },
        row.at_ms,
      );

      // The host is going down, or the work was held again meanwhile.
      if (
        result.kind === 'kept' ||
        (result.kind === 'not-run' && result.result.kind === 'stopped')
      ) {
        continue;
      }
    }

    await write(async (ktx) => {
      const left = await ktx.db
        .selectFrom('kernel_kept_answers')
        .select('question_id')
        .where('event_id', '=', row.event_id)
        .executeTakeFirst();

      if (left !== undefined) {
        await ktx.append({
          kind: 'kernel.kept-answer-dropped',
          subject: { type: 'kernel.question', id: row.question_id },
        });
      }
    });
  }
}

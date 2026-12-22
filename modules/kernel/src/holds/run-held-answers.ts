import { toTagged } from '@zgeoff/std';
import type { KernelContext, KernelParts } from '../kernel-parts.ts';
import { answerQuestion } from '../questions/answer-question.ts';
import { QUESTION_SCHEMAS } from '../questions/question-schemas.ts';
import type { QuestionID } from '../types.ts';
import { ANSWER_HELD_PAYLOAD, HELD_ANSWER_DROPPED } from './constants.ts';
import { readHolds } from './read-holds.ts';

// Gives each held answer again once nothing holds its work, with the same checks as the first time.
// One that no longer stands, such as for a card that changed, is dropped, and the question waits.
export async function runHeldAnswers(
  context: KernelContext,
  parts: KernelParts,
  write: KernelContext['write'],
): Promise<void> {
  const ready = await context.read(async (ktx) => {
    const rows = await ktx.db
      .selectFrom('kernel_held_answers')
      .selectAll()
      .orderBy('at_ms')
      .orderBy('question_id')
      .execute();

    const held = [];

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
        held.push({ row, payload: await context.log.readPayload(ktx.tx, row.event_id) });
      }
    }

    return held;
  });

  for (const entry of ready) {
    const row = entry.row;
    const payload = entry.payload;

    if (payload.kind === 'present') {
      const given = ANSWER_HELD_PAYLOAD.parse(payload.payload);

      const result = await answerQuestion(
        { context, parts, reads: [] },
        { actor: given.actor, presence: given.presence },
        { ...given.answer, questionID: toTagged<QuestionID>(row.question_id) },
        row.at_ms,
      );

      // The host is going down, or the work was held again meanwhile.
      if (
        result.kind === 'held' ||
        (result.kind === 'not-run' && result.result.kind === 'stopped')
      ) {
        continue;
      }
    }

    await write(async (ktx) => {
      const left = await ktx.db
        .selectFrom('kernel_held_answers')
        .select('question_id')
        .where('event_id', '=', row.event_id)
        .executeTakeFirst();

      if (left !== undefined) {
        await ktx.append({
          kind: HELD_ANSWER_DROPPED,
          subject: { type: 'kernel.question', id: row.question_id },
        });
      }
    });
  }
}

import { z } from 'zod';
import type { Answerer, KernelWriteTx } from '../kernel-parts.ts';
import type { Answer, AnswerResult, Hold } from '../types.ts';
import { ANSWER_HELD, ANSWER_HELD_PAYLOAD } from './constants.ts';

// Holds an approval for when its work goes on. The question stays open, so the user can still
// change their mind, and a later answer takes the place of this one.
export async function writeHeldAnswer(
  ktx: KernelWriteTx,
  answerer: Answerer,
  answer: Answer,
  by: readonly Hold[],
): Promise<AnswerResult> {
  const question = await ktx.db
    .selectFrom('kernel_questions')
    .select('action_id')
    .where('question_id', '=', answer.questionID)
    .executeTakeFirstOrThrow();

  await ktx.append({
    kind: ANSWER_HELD,
    subject: { type: 'kernel.question', id: answer.questionID },
    references: [{ role: 'copies', target: { type: 'kernel.action', id: question.action_id } }],
    payload: z.record(z.string(), z.json()).parse(
      ANSWER_HELD_PAYLOAD.parse({
        actor: answerer.actor,
        presence: answerer.presence,
        cause: answerer.cause,
        answer,
      }),
    ),
  });

  return { kind: 'held', by };
}

import { z } from 'zod';
import type { Answerer, KernelWriteTx } from '../kernel-parts.ts';
import type { Answer, AnswerResult, Hold } from '../types.ts';
import { ANSWER_HELD, ANSWER_HELD_PAYLOAD } from './constants.ts';

// Holds an answer for when its work goes on. The question stays open, so the user can still
// change their mind, and a later answer takes the place of this one.
export async function writeHeldAnswer(
  ktx: KernelWriteTx,
  answerer: Answerer,
  answer: Answer,
  by: readonly Hold[],
): Promise<AnswerResult> {
  await ktx.append({
    kind: ANSWER_HELD,
    subject: { type: 'kernel.question', id: answer.questionID },
    clear: {
      work:
        answerer.work === undefined
          ? null
          : { ...answerer.work, audience: [...answerer.work.audience] },
    },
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

import type { KernelWriteTx } from '../kernel-parts.ts';
import { pickRestartedExpiry } from '../questions/decisions/pick-restarted-expiry.ts';
import { HELD_ANSWER_DROPPED } from './constants.ts';
import type { HeldAnswerRow } from './types.ts';

// Drops a held answer and gives its open question its full time to answer again. Does nothing once
// the answer has left the held ones, as an approval that ran has.
export async function writeHeldAnswerDropped(
  ktx: KernelWriteTx,
  row: HeldAnswerRow,
): Promise<void> {
  const left = await ktx.db
    .selectFrom('kernel_held_answers')
    .select('question_id')
    .where('event_id', '=', row.event_id)
    .executeTakeFirst();

  if (left === undefined) {
    return;
  }

  const question = await ktx.db
    .selectFrom('kernel_questions')
    .selectAll()
    .where('question_id', '=', row.question_id)
    .executeTakeFirstOrThrow();

  const expiry = pickRestartedExpiry(question, ktx.nowMs);

  await ktx.append({
    kind: HELD_ANSWER_DROPPED,
    subject: { type: 'kernel.question', id: row.question_id },
    ...(question.state === 'open'
      ? {
          clear: {
            asksAgain: {
              atMs: ktx.nowMs,
              expiresAtMs: expiry?.atMs ?? null,
              expirySource: expiry?.source ?? null,
            },
          },
        }
      : {}),
  });
}

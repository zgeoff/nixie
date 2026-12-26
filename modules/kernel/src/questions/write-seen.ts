import type { KernelWriteTx } from '../kernel-parts.ts';
import type { QuestionID } from '../types.ts';

// Only the first time a card was on screen counts, so a card shown again appends nothing.
export async function writeSeen(ktx: KernelWriteTx, questionID: QuestionID): Promise<void> {
  const row = await ktx.db
    .selectFrom('kernel_questions')
    .select('seen_at_ms')
    .where('question_id', '=', questionID)
    .executeTakeFirst();

  if (row === undefined || row.seen_at_ms !== null) {
    return;
  }

  await ktx.append({
    kind: 'kernel.question-seen',
    subject: { type: 'kernel.question', id: questionID },
    clear: { atMs: ktx.nowMs },
  });
}

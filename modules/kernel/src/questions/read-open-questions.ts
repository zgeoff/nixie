import type { KernelParts, KernelReadTx } from '../kernel-parts.ts';
import type { OpenQuestions, QuestionsAbout } from './types.ts';

// The open questions whose held action names the subject in its cause, or uses it, or that the asker
// proposed, oldest first, each with when a client first showed its card.
export async function readOpenQuestions(
  ktx: KernelReadTx,
  parts: KernelParts,
  about: QuestionsAbout,
): Promise<OpenQuestions> {
  const questions = await parts().questions.read(ktx, {
    state: 'open',
    ...toFilter(about),
  });

  const rows = await ktx.db
    .selectFrom('kernel_questions')
    .select(['question_id', 'seen_at_ms'])
    .where('state', '=', 'open')
    .execute();

  const seen = new Map(rows.map((row) => [row.question_id, row.seen_at_ms]));

  const open: OpenQuestions[number][] = [];

  for (const question of questions) {
    open.push({ ...question, seenAtMs: seen.get(question.id) ?? null });
  }

  return open;
}

function toFilter(about: QuestionsAbout) {
  if ('asker' in about) {
    return { asker: about.asker };
  }

  return 'uses' in about ? { uses: about.uses } : { cause: about };
}

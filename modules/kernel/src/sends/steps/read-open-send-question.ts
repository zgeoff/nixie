import type { KernelWriteTx } from '../../kernel-parts.ts';
import type { QuestionRow } from '../../questions/types.ts';

// The question that a send waits on, if one is open.
export function readOpenSendQuestion(
  ktx: KernelWriteTx,
  sendID: string,
): Promise<QuestionRow | undefined> {
  return ktx.db
    .selectFrom('kernel_questions')
    .selectAll()
    .where('send_id', '=', sendID)
    .where('state', '=', 'open')
    .executeTakeFirst();
}

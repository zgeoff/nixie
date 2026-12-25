import type { WriteTx } from '@heynixie/kernel';
import type { CodingScope, SessionRow } from '../types.ts';
import { writeHappened } from './write-happened.ts';

// Tells of each message that the ended session gave no answer to.
export async function writeUnanswered(
  tx: WriteTx<CodingScope>,
  session: SessionRow,
  atMs: number,
): Promise<void> {
  const unanswered = await tx.db
    .selectFrom('coding_questions')
    .select('message_ref')
    .where('session_id', '=', session.session_id)
    .where('message_ref', 'is not', null)
    .where('message_ref', 'not in', (known) =>
      known
        .selectFrom('coding_history')
        .select('message_ref')
        .where('session_id', '=', session.session_id)
        .where('message_ref', 'is not', null),
    )
    .execute();

  for (const question of unanswered) {
    await writeHappened(tx, session, {
      what: 'unanswered',
      atMs,
      eventKey: null,
      messageRef: question.message_ref,
      text: 'the session ended',
    });
  }
}

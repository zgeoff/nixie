import type { WriteTx } from '@heynixie/kernel';
import { CODING_KINDS, SESSION_SUBJECT_TYPE } from '../constants.ts';
import type { CodingScope, SessionRow } from '../types.ts';
import { writeCodingEvent } from './write-coding-event.ts';
import { writeHappened } from './write-happened.ts';

interface End {
  readonly reason: 'ended' | 'stopped';
  readonly atMs: number;

  // Its last reply, or null when nixie has none.
  readonly text: string | null;

  // The thread that stopped it, which hears that from its own call.
  readonly stoppedBy: string | null;
}

// Ends a session: each message with no answer is told so, then the end, and no card for it stays up.
export async function writeEnd(
  tx: WriteTx<CodingScope>,
  session: SessionRow,
  end: End,
): Promise<void> {
  const sessionID = session.session_id;

  const unanswered = await tx.db
    .selectFrom('coding_questions')
    .select('message_ref')
    .where('session_id', '=', sessionID)
    .where('message_ref', 'is not', null)
    .where('message_ref', 'not in', (known) =>
      known
        .selectFrom('coding_history')
        .select('message_ref')
        .where('session_id', '=', sessionID)
        .where('message_ref', 'is not', null),
    )
    .execute();

  for (const question of unanswered) {
    await writeHappened(tx, session, {
      what: 'unanswered',
      atMs: end.atMs,
      eventKey: null,
      messageRef: question.message_ref,
      text: 'the session ended',
    });
  }

  await writeHappened(tx, session, {
    what: 'ended',
    atMs: end.atMs,
    eventKey: null,
    messageRef: null,
    text: end.text,
    ...(end.stoppedBy !== null && end.stoppedBy === session.thread_id ? { isKnown: true } : {}),
  });

  await writeCodingEvent(tx, {
    kind: CODING_KINDS.ended,
    sessionID,
    clear: { reason: end.reason },
  });

  await tx.withdrawQuestions({ type: SESSION_SUBJECT_TYPE, id: sessionID });
}

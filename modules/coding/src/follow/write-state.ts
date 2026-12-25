import type { WriteTx } from '@heynixie/kernel';
import { END_REPLY_CHARS } from '../constants.ts';
import { writeEnd } from '../record/write-end.ts';
import { writeHappened } from '../record/write-happened.ts';
import { renderCutText } from '../sessions/render-cut-text.ts';
import { readHappenedText } from '../state/read-happened-text.ts';
import type { CodingScope, SessionRow } from '../types.ts';
import type { LiveState } from './types.ts';

// Saves a session's state, or its new question, when nixie has another.
export async function writeState(
  tx: WriteTx<CodingScope>,
  session: SessionRow,
  live: LiveState,
): Promise<void> {
  // A start can answer with a session that has ended already, so an end is written whatever nixie has.
  if (live.state === 'ended') {
    await writeEnd(tx, session, {
      reason: 'ended',
      atMs: live.atMs,
      text: live.lastReply === null ? null : renderCutText(live.lastReply, END_REPLY_CHARS),
      stoppedBy: null,
    });

    return;
  }

  const text = live.state === 'waiting' ? live.question : null;

  if (session.state === live.state) {
    const asked = await readQuestion(tx, session);

    if (text === null || text === asked) {
      return;
    }
  }

  await writeHappened(tx, session, {
    what: live.state,
    atMs: live.atMs,
    eventKey: null,
    messageRef: null,
    text,

    // Whoever joined it while it waited read that in the result.
    ...(session.state === live.state && session.question_event_id === null
      ? { isKnown: true }
      : {}),
  });
}

async function readQuestion(tx: WriteTx<CodingScope>, session: SessionRow): Promise<string | null> {
  if (session.question_event_id === null) {
    return null;
  }

  const texts = await readHappenedText(tx, [session.question_event_id]);

  return texts.get(session.question_event_id) ?? null;
}

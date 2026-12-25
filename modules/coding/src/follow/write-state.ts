import type { WriteTx } from '@heynixie/kernel';
import { END_REPLY_CHARS } from '../constants.ts';
import { writeEnd } from '../record/write-end.ts';
import { writeHappened } from '../record/write-happened.ts';
import { renderCutText } from '../sessions/render-cut-text.ts';
import type { CodingScope, SessionRow } from '../types.ts';
import type { LiveState } from './types.ts';

// Saves a session's state when it isn't the one nixie has.
export async function writeState(
  tx: WriteTx<CodingScope>,
  session: SessionRow,
  live: LiveState,
): Promise<void> {
  if (session.state === live.state) {
    return;
  }

  if (live.state === 'ended') {
    await writeEnd(tx, session, {
      reason: 'ended',
      atMs: live.atMs,
      text: live.lastReply === null ? null : renderCutText(live.lastReply, END_REPLY_CHARS),
      stoppedBy: null,
    });

    return;
  }

  await writeHappened(tx, session, {
    what: live.state,
    atMs: live.atMs,
    eventKey: null,
    messageRef: null,
    text: live.state === 'waiting' ? live.question : null,
  });
}

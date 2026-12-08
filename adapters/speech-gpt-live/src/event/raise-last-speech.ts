import type { GPTLiveSession } from '../types';
import { flushHeardSlices } from './flush-heard-slices';
import { flushTalkSlices } from './flush-talk-slices';
import { raiseAnswersPlayed } from './raise-answers-played';

// Raises what the session's speech still holds as it ends: each answer gets its `answer_played`, and
// the speech not yet raised becomes `heard` and `spoke`. A session that ends with no close from
// nixie cuts off the line that was playing.
export function raiseLastSpeech(session: GPTLiveSession): void {
  for (const line of session.lines) {
    if (line.isPlaying && !session.isClosing) {
      line.isCutOffByLayer = true;
    }

    line.isPlaying = false;
  }

  session.pendingEventIDs.clear();

  raiseAnswersPlayed(session);
  flushHeardSlices(session, Number.POSITIVE_INFINITY);
  flushTalkSlices(session);
}

import type { GPTLiveSession } from '../types';
import { flushTalkSlices } from './flush-talk-slices';
import { raiseAnswersPlayed } from './raise-answers-played';

// Raises what the session's speech still holds as the session ends, before anything waits for the
// quiet: every line is over and no part it waited on will come, so each answer gets its
// `answer_played`, and the small talk not yet raised becomes `spoke`.
export function raiseLastSpeech(session: GPTLiveSession): void {
  for (const line of session.lines) {
    line.isPlaying = false;
  }

  session.pendingEventIDs.clear();

  raiseAnswersPlayed(session);
  flushTalkSlices(session);
}

import { raiseSpeechEvent } from '../session/raise-speech-event';
import type { GPTLiveSession, SpokenLine } from '../types';
import { pickAnswerPlayed } from './pick-answer-played';

// Tells the module how the speech layer played each answer that has started, gone quiet and has no
// part left that the provider may still take or refuse, once per answer.
export function raiseAnswersPlayed(session: GPTLiveSession): void {
  for (const line of session.lines) {
    if (
      line.kind === 'answer' &&
      line.handOffID !== null &&
      line.startMs !== null &&
      !line.isPlaying &&
      !line.isPlayedRaised &&
      !hasPendingPart(session, line)
    ) {
      line.isPlayedRaised = true;

      raiseSpeechEvent(session, pickAnswerPlayed(line, line.handOffID));
    }
  }
}

function hasPendingPart(session: GPTLiveSession, line: SpokenLine): boolean {
  return [...session.pendingEventIDs].some((eventID) => eventID.startsWith(`${line.eventID}.`));
}

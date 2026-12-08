import { raiseSpeechEvent } from '../session/raise-speech-event';
import type { GPTLiveSession, SpokenLine } from '../types';
import { pickAnswerPlayed } from './pick-answer-played';

// Once the speech layer goes quiet, tells the module how it played each answer that was playing and
// whose parts the provider has all taken, once per answer.
export function raiseAnswersPlayed(session: GPTLiveSession): void {
  for (const line of session.lines) {
    if (
      line.kind === 'answer' &&
      line.handOffID !== null &&
      line.isPlaying &&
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

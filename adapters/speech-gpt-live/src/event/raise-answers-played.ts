import { raiseSpeechEvent } from '../session/raise-speech-event';
import type { GPTLiveSession, SpokenLine } from '../types';

// Tells the module how the speech layer played each answer it spoke words of, once the answer has
// gone quiet with no part left that the provider may still take or refuse, once per answer. An
// answer the layer spoke no words of has nothing to time.
export function raiseAnswersPlayed(session: GPTLiveSession): void {
  for (const line of session.lines) {
    if (
      line.kind === 'answer' &&
      line.handOffID !== null &&
      line.firstSpokenAtMs !== null &&
      !line.isPlaying &&
      !line.isPlayedRaised &&
      !hasPendingPart(session, line)
    ) {
      line.isPlayedRaised = true;

      raiseSpeechEvent(session, {
        kind: 'answer_played',
        handOffID: line.handOffID,
        firstAudioMs: line.firstSpokenAtMs - line.sentAtMs,
        isCutOffByLayer: line.isCutOffByLayer,
        isInterruptedByYou: line.isCutting,
      });
    }
  }
}

function hasPendingPart(session: GPTLiveSession, line: SpokenLine): boolean {
  return [...session.pendingEventIDs].some((eventID) => eventID.startsWith(`${line.eventID}.`));
}

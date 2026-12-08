import { cutSettleMs } from '../constants';
import { raiseSpeechEvent } from '../session/raise-speech-event';
import { pickHeardChars } from '../text/pick-heard-chars';
import type { GPTLiveOptions, GPTLiveSession, SpokenLine } from '../types';
import { findSpeakingLine } from './find-speaking-line';
import { joinSlices } from './join-slices';
import { raiseAnswersPlayed } from './raise-answers-played';

// The provider reports no cut, so the user starting to talk while the speech layer speaks an answer
// is one. After a short wait for the transcript of the last words, the event counts how much of the
// sent answer the speech up to that point covers.
export function startCut(options: GPTLiveOptions, session: GPTLiveSession, cutAtMs: number): void {
  const line = findSpeakingLine(session.lines, cutAtMs);

  if (
    line === undefined ||
    line.kind !== 'answer' ||
    line.handOffID === null ||
    !line.isPlaying ||
    line.isCutting
  ) {
    return;
  }

  line.isCutting = true;

  const handOffID = line.handOffID;

  void raiseCut(options, session, { line, handOffID, cutAtMs });
}

interface CutPoint {
  readonly line: SpokenLine;
  readonly handOffID: string;
  readonly cutAtMs: number;
}

async function raiseCut(
  options: GPTLiveOptions,
  session: GPTLiveSession,
  cut: CutPoint,
): Promise<void> {
  await options.clock.sleep(cutSettleMs, session.stopping.signal);

  if (!session.isClosed) {
    // the speech layer stops an answer where the user's speech starts, so the cut ends the line
    cut.line.isCut = true;
    cut.line.isPlaying = false;

    raiseSpeechEvent(session, {
      kind: 'cut',
      handOffID: cut.handOffID,
      heardChars: pickHeardChars(cut.line.sentText, readSpokenBefore(cut.line, cut.cutAtMs)),
    });

    raiseAnswersPlayed(session);
  }
}

function readSpokenBefore(line: SpokenLine, cutAtMs: number): string {
  return joinSlices(line.spoken.filter((slice) => slice.startMs < cutAtMs));
}

import type { SpeechEvent } from '@heynixie/calls';
import { pickHeardChars } from '../text/pick-heard-chars';
import type { SpokenLine } from '../types';
import { joinSlices } from './join-slices';

// How the speech layer played one answer. It paraphrases, so it counts as stopping short when the
// words it spoke align to less of the sent answer than the answer's own words do.
export function pickAnswerPlayed(
  line: Pick<SpokenLine, 'sentText' | 'spoken' | 'sentAtMs' | 'firstSpokenAtMs' | 'isCutting'>,
  handOffID: string,
): SpeechEvent {
  const isInterruptedByYou = line.isCutting;
  const heardChars = pickHeardChars(line.sentText, joinSlices(line.spoken));

  return {
    kind: 'answer_played',
    handOffID,
    firstAudioMs: line.firstSpokenAtMs === null ? null : line.firstSpokenAtMs - line.sentAtMs,
    isCutOffByLayer:
      !isInterruptedByYou && heardChars < pickHeardChars(line.sentText, line.sentText),
    isInterruptedByYou,
  };
}

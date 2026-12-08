import type { SpeechEvent } from '@heynixie/calls';
import { isAnswerCutShort } from '../text/is-answer-cut-short';
import type { SpokenLine } from '../types';
import { joinSlices } from './join-slices';

// How the speech layer played one answer. A user who talked over it cut it, and otherwise the layer
// counts as stopping short when what it spoke leaves part of the answer unsaid.
export function pickAnswerPlayed(
  line: Pick<SpokenLine, 'sentText' | 'spoken' | 'sentAtMs' | 'firstSpokenAtMs' | 'isCutting'>,
  handOffID: string,
): SpeechEvent {
  const isInterruptedByYou = line.isCutting;

  return {
    kind: 'answer_played',
    handOffID,
    firstAudioMs: line.firstSpokenAtMs === null ? null : line.firstSpokenAtMs - line.sentAtMs,
    isCutOffByLayer:
      !isInterruptedByYou && isAnswerCutShort(line.sentText, joinSlices(line.spoken)),
    isInterruptedByYou,
  };
}

import type { Impact } from '@heynixie/kernel';
import { TIMER_SUBJECT_TYPE } from '../constants.ts';
import { MOVES_TIME } from './constants.ts';

// A card to move a wait's next time closes when the wait ends, and when that time comes or moves.
export function toMoveImpact(waitID: string): Impact {
  return {
    ...MOVES_TIME,
    uses: [
      { type: 'threads.wait', id: waitID },
      { type: TIMER_SUBJECT_TYPE, id: waitID },
    ],
  };
}

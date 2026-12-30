import { match } from 'ts-pattern';
import type { Turn } from './types.ts';

// How a turn ended, when you need to know. A failed turn shows no line, because the message under it
// says why it failed.
export function formatTurnEnd(
  turn: Pick<Turn, 'outcome' | 'replyID'>,
  hasCutIn: boolean,
  isOrdinary = false,
): string | null {
  return match(turn.outcome)
    .with('finished', () => (turn.replyID === null ? 'This turn ended with no reply.' : null))
    .with('interrupted', () => {
      if (isOrdinary) {
        return 'This turn was interrupted.';
      }

      return hasCutIn ? 'Your message cut in.' : 'You interrupted this turn.';
    })
    .with(
      'limit',
      () => 'nixie stopped this turn at its limit of model requests. Send a message to go on.',
    )
    .with('failed', () => (isOrdinary ? 'This turn failed.' : null))
    .with(null, () => null)
    .exhaustive();
}

import { match } from 'ts-pattern';
import type { EndedTurn } from './types.ts';

// How a turn ended, when the owner needs to know; a finished turn says nothing.
// A failed turn shows no line, since the loop posts its own message that says why it failed.
export function formatTurnEnd(turn: EndedTurn): string | null {
  return match(turn.outcome)
    .with('finished', () => null)
    .with('interrupted', () => 'You stopped this turn.')
    .with('failed', () => null)
    .with(
      'limit',
      () => 'nixie stopped this turn at its limit of model requests. Send a message to go on.',
    )
    .exhaustive();
}

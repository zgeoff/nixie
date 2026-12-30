import { match } from 'ts-pattern';
import type { Turn } from './types.ts';

// How a turn ended, when you need to know.
export function formatTurnEnd(outcome: Turn['outcome']): string | null {
  return match(outcome)
    .with('interrupted', () => 'This turn was interrupted.')
    .with(
      'limit',
      () => 'nixie stopped this turn at its limit of model requests. Send a message to go on.',
    )
    .with('failed', () => 'This turn failed.')
    .with('finished', null, () => null)
    .exhaustive();
}

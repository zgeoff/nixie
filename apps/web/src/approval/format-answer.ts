import { match } from 'ts-pattern';
import type { HoldAnswer } from '../types.ts';

// How an answered hold ended, from the API's answer and never from a model.
export function formatAnswer(answer: HoldAnswer): string {
  const reason = answer.reason === undefined ? '' : `: ${answer.reason}`;

  return match(answer.state)
    .with('done', () => 'Approved. nixie ran it.')
    .with('rejected', () => 'Rejected. nixie did not run it.')
    .with('failed', () => `Approved, but it failed when it ran${reason}.`)
    .with('invalid', () => `Approved, but its input was refused when it ran${reason}.`)
    .exhaustive();
}

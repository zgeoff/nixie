import type { WaitBreak } from '../types.ts';

// The mark a wait keeps while its trigger is offered and its match fits, until it is set again: the
// thread that refused it has ended, or the last firing it could hear has gone by.
export function pickLastingBreak(broken: WaitBreak | null): 'refused' | 'missed' | null {
  return broken === 'refused' || broken === 'missed' ? broken : null;
}

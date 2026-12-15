import type { TurnState } from './types.ts';

// A refused or blocked turn is final: the caller aborts the query.
export function isSettled(state: TurnState): boolean {
  return state.outcome === 'refused' || state.outcome === 'blocked';
}

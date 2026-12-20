import type { ActionState } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { MandateState } from './types.ts';

export interface MandateFacts {
  readonly state: ActionState;

  // null once a forget erased what the proposal said, so its end is unknown
  readonly expiresAtMs: number | null;
  readonly nowMs: number;

  // whether every rule the mandate wrote is still in force, unchanged
  readonly isInForce: boolean;
}

// A mandate's state from its proposal's action. A card nobody answered by the end lapses, and a
// mandate whose rules you retired or changed has ended. A proposal that never reached a card, such
// as one a deny rule refused, is no mandate, so it reads as null.
export function pickMandateState(facts: MandateFacts): MandateState | null {
  const isOver = facts.expiresAtMs !== null && facts.expiresAtMs <= facts.nowMs;

  return match(facts.state)
    .returnType<MandateState | null>()
    .with('asked', 'preparing', () => (isOver ? 'lapsed' : 'pending'))
    .with('done', () => {
      if (!facts.isInForce) {
        return 'ended';
      }

      return isOver ? 'expired' : 'active';
    })
    .with('rejected', () => 'rejected')
    .with('expired', 'withdrawn', () => 'lapsed')
    .otherwise(() => null);
}

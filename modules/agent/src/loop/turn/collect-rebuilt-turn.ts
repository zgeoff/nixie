import type { LoopRecord, RenewalReason } from '../state/types.ts';
import { collectMovedTurn } from './collect-moved-turn.ts';
import { collectOpenTurnStart } from './collect-open-turn-start.ts';
import { collectOpenTurn } from './pick-step.ts';

// What a rebuilt transcript keeps whole of the turn that was open, from the records before the rebuild. A
// turn that moved to another model keeps its calls and results, and any other keeps its messages and news.
export function collectRebuiltTurn(
  before: readonly LoopRecord[],
  reason: RenewalReason,
): LoopRecord[] {
  return reason === 'model'
    ? collectMovedTurn(collectOpenTurn(before))
    : collectOpenTurnStart(before);
}

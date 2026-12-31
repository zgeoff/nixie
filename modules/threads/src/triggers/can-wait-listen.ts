import { canWaitFire } from './can-wait-fire.ts';
import type { TriggerDeps, WaitRow } from './types.ts';

// Whether the wait may hear its trigger as the table is now. The trigger of a whole thread has no
// column of its own: each agent's is read when the trigger comes.
export function canWaitListen(
  deps: Pick<TriggerDeps, 'getKnown' | 'operationsFor'>,
  row: WaitRow,
): boolean {
  return isThreadWait(row) ? deps.getKnown().offers.has(row.trigger_name) : canWaitFire(deps, row);
}

// Whether the wait is the trigger of a whole shared thread.
export function isThreadWait(row: Pick<WaitRow, 'target_id' | 'agent_id'>): boolean {
  return row.target_id !== null && row.agent_id === null;
}

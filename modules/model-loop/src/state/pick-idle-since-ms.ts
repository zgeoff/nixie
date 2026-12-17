import { collectOpenTurn } from '../turn/pick-step.ts';
import { collectPendingWakes } from './collect-pending-wakes.ts';
import type { LoopRecord } from './types.ts';

// When the thread's last turn ended, so an idle thread can be woken. null while busy, before the
// first turn, and after a wake-only turn that failed until another turn ends, as v1 held its clock
// until the owner wrote: an outage tells the owner once, not once per wait.
export function pickIdleSinceMs(records: readonly LoopRecord[]): number | null {
  if (collectOpenTurn(records) !== null || collectPendingWakes(records).length > 0) {
    return null;
  }

  const ended = records.findLast((record) => record.kind === 'turn-ended');

  if (ended === undefined || (ended.outcome === 'failed' && isWakeOnly(records, ended.turnID))) {
    return null;
  }

  return ended.atMs;
}

function isWakeOnly(records: readonly LoopRecord[], turnID: string): boolean {
  const inputs = records.filter((record) => record.kind === 'input' && record.turnID === turnID);

  return inputs.length > 0 && inputs.every((record) => record.kind === 'input' && record.wake);
}

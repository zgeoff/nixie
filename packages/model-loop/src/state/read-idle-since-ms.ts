import type { WriteTx } from '@heynixie/core';
import { collectOpenTurn } from '../turn/pick-step.ts';
import { collectPendingWakes } from './collect-pending-wakes.ts';
import { readThreadRecords } from './read-thread-records.ts';
import type { LoopRecord } from './types.ts';

// When the thread's last turn ended, so a trigger can wake an idle thread. null while busy, before
// the first turn, and after a wake-only turn that failed until another turn ends, as v1 held its
// clock until the owner wrote: an outage tells the owner once, not once per wait.
export function readIdleSinceMs(tx: WriteTx, threadID: string): number | null {
  const records = readThreadRecords(tx, threadID);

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

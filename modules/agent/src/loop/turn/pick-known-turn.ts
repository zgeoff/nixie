import type { LoopRecord } from '../state/types.ts';
import { isFailedCompaction } from './is-failed-compaction.ts';
import type { KnownTurn } from './types.ts';

// What the records tell of an open turn that this process meets for the first time. One that has an
// answer was open before a restart, which cut it unless it only waited to try its model again. A
// turn told where its actions stand isn't told again until a later answer holds a tool use.
export function pickKnownTurn(turnID: string, records: readonly LoopRecord[]): KnownTurn {
  const last = records.at(-1);

  const isWaiting =
    last?.kind === 'request-ended' &&
    last.error !== null &&
    last.error !== 'overflow' &&
    last.stop !== 'output_cap' &&
    !isFailedCompaction(last);

  const toldAt = records.findLastIndex((record) => record.kind === 'task-state');
  const sinceTold = records.slice(toldAt + 1);

  return {
    turnID,
    isCut: !isWaiting && sinceTold.some((record) => record.kind === 'message'),
    hasLookedForRestore: false,
    unkept: null,
    retry: isWaiting ? { reason: last.error, nextAtMs: 0 } : null,
    waitsFor: null,
  };
}

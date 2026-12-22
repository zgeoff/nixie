import type { LoopRecord } from '../state/types.ts';
import { isFailedCompaction } from './pick-step.ts';
import type { KnownTurn } from './types.ts';

// What the records tell of an open turn that this process meets for the first time. One that has sent
// a request was open before a restart, which cut it unless it only waited to try its model again.
export function pickKnownTurn(turnID: string, records: readonly LoopRecord[]): KnownTurn {
  const last = records.at(-1);

  const isWaiting =
    last?.kind === 'request-ended' &&
    last.error !== null &&
    last.error !== 'overflow' &&
    !isFailedCompaction(last);

  return {
    turnID,
    isCut: !isWaiting && records.some((record) => record.kind === 'request-started'),
    retryAtMs: isWaiting ? 0 : null,
  };
}

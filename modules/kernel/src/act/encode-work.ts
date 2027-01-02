import type { UseLimit } from '../authoring/is-use-allowed.ts';
import type { WorkScope } from '../types.ts';

// The action index compares the recorded instructions before opening any words from the log.
export function encodeWork(work: WorkScope, onlyUses: readonly UseLimit[]): string {
  return JSON.stringify({
    caller: work.caller,
    requesterID: work.requesterID,
    audience: work.audience,
    onlyUses: onlyUses.map((limit) => ({ type: limit.type, in: limit.in })),
  });
}

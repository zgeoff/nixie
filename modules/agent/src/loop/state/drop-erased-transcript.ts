import type { LoopRecord } from './types.ts';

// Result expiry and older erasures of quoted words leave these records intact. An erased
// record of one of these kinds marks a whole transcript that the agent removed.
const COPYLESS_KINDS: ReadonlySet<LoopRecord['kind']> = new Set([
  'request-started',
  'request-ended',
  'turn-ended',
  'cursor',
  'interrupt',
  'cleared',
]);

// What a thread's transcript holds since it was last erased whole.
export function dropErasedTranscript(records: readonly LoopRecord[]): readonly LoopRecord[] {
  // One that was erased before its first request holds none of those kinds.
  if (records.every((record) => record.erased)) {
    return [];
  }

  const index = records.findLastIndex((record) => record.erased && COPYLESS_KINDS.has(record.kind));

  return records.slice(index + 1).filter((record) => index === -1 || !record.erased);
}

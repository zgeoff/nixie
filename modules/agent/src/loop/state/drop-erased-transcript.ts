import type { LoopRecord } from './types.ts';

// These records copy nothing, so one of them loses its words only when the whole transcript is erased.
const COPYLESS_KINDS: ReadonlySet<LoopRecord['kind']> = new Set([
  'request-started',
  'request-ended',
  'turn-ended',
  'cursor',
  'interrupt',
  'cleared',
]);

// What a thread's transcript holds since it was last erased whole, as forgetting a task erases it.
export function dropErasedTranscript(records: readonly LoopRecord[]): readonly LoopRecord[] {
  // One that was erased before its first request holds none of those kinds.
  if (records.every((record) => record.erased)) {
    return [];
  }

  const index = records.findLastIndex((record) => record.erased && COPYLESS_KINDS.has(record.kind));

  return records.slice(index + 1).filter((record) => index === -1 || !record.erased);
}

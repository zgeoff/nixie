import type { LoopRecord } from '../state/types.ts';

export function isUncountedEnd(record: LoopRecord): boolean {
  return record.kind === 'request-ended' && (record.error === 'auth' || record.cutBy === 'user');
}

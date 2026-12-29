import type { LoopRecord } from '../state/types.ts';
import { isKeptInCompaction } from './is-kept-in-compaction.ts';

export function collectCompactionRecords(
  records: readonly LoopRecord[],
  turnID: string,
): readonly LoopRecord[] {
  return records.filter(
    (record) => !('turnID' in record && record.turnID === turnID && isKeptInCompaction(record)),
  );
}

import type { LoopRecord } from '../state/types.ts';

// The records before a summary that can still show, which leaves out the turn that compacted.
export function collectBeforeSummary(
  before: readonly LoopRecord[],
  compactedTurnID: string | null,
): readonly LoopRecord[] {
  return before.filter(
    (record) =>
      compactedTurnID === null || !('turnID' in record && record.turnID === compactedTurnID),
  );
}

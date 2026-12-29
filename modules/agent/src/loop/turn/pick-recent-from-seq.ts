import type { LoopRecord } from '../state/types.ts';
import { collectRecent } from './build-model-request.ts';
import type { RequestLayout } from './build-model-request.ts';
import { collectBeforeSummary } from './collect-before-summary.ts';
import { dropOmittedTurns } from './drop-omitted-turns.ts';
import type { OpenedPayloads } from './types.ts';

// The seq of the oldest message that a request keeps from before its summary, or null when it keeps
// none.
export function pickRecentFromSeq(
  allRecords: readonly LoopRecord[],
  payloads: OpenedPayloads,
  layout: RequestLayout,
): number | null {
  const records = dropOmittedTurns(allRecords);

  const openingIndex = records.findLastIndex(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const opening = records[openingIndex];

  if (opening?.kind !== 'compacted') {
    return null;
  }

  const before = collectBeforeSummary(records.slice(0, openingIndex), opening.turnID);

  return collectRecent(before, payloads, layout).fromSeq;
}

import type { LoopRecord } from '../state/types.ts';
import { isKeptInCompaction } from './is-kept-in-compaction.ts';

// The records in the order the model reads them, without the opening, which leads them all. A context is recorded after the messages it was
// read for, and the model reads it before them and their news, so the user's own words come last.
export function collectSentOrder(records: readonly LoopRecord[]): readonly LoopRecord[] {
  const ordered: LoopRecord[] = [];

  for (const record of records) {
    if (record.kind === 'opened') {
      continue;
    }

    if (record.kind === 'request-ended' && record.purpose === 'compaction') {
      const start = ordered.findLastIndex(
        (item) =>
          item.kind === 'turn-ended' || item.kind === 'renewed' || item.kind === 'compacted',
      );

      const turn = ordered.splice(start + 1);

      const isPending = (item: LoopRecord) =>
        'turnID' in item && item.turnID === record.turnID && isKeptInCompaction(item);

      ordered.push(
        ...turn.filter((item) => !isPending(item)),
        ...turn.filter((item) => isPending(item)),
      );
    }

    if (record.kind === 'tool-use-ended') {
      ordered.splice(pickResultIndex(ordered, record.toolUseID), 0, record);
      continue;
    }

    if (record.kind !== 'context') {
      ordered.push(record);
      continue;
    }

    const lastOther = ordered.findLastIndex(
      (other) =>
        (other.kind !== 'input' && other.kind !== 'news') || other.turnID !== record.turnID,
    );

    ordered.splice(lastOther + 1, 0, record);
  }

  return ordered;
}

// Right after the answer that made the call and the results that follow it, or last when no answer did.
// A message can join the turn while a call waits for your approval, and a provider refuses a call whose
// result doesn't come straight after it.
function pickResultIndex(ordered: readonly LoopRecord[], toolUseID: string): number {
  const askedAt = ordered.findLastIndex(
    (record) => record.kind === 'message' && record.toolUses.some((use) => use.id === toolUseID),
  );

  if (askedAt === -1) {
    return ordered.length;
  }

  const results = ordered
    .slice(askedAt + 1)
    .findIndex((record) => record.kind !== 'tool-use-ended');

  return results === -1 ? ordered.length : askedAt + 1 + results;
}

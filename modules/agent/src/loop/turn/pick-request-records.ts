import type { LoopRecord } from '../state/types.ts';
import { collectRebuiltTurn } from './collect-rebuilt-turn.ts';
import { dropOmittedTurns } from './drop-omitted-turns.ts';
import { isKeptInCompaction } from './is-kept-in-compaction.ts';

interface RequestRecords {
  // The records the request uses whatever their words say.
  readonly shown: readonly LoopRecord[];

  // The messages before a compaction, in seq order. The request shows only the newest of them,
  // until the recent budget is used up, which only their words can tell.
  readonly recent: readonly LoopRecord[];
}

// The records whose words the request builder can read, for the same records it is given.
export function pickRequestRecords(allRecords: readonly LoopRecord[]): RequestRecords {
  const records = dropOmittedTurns(allRecords);

  const openingIndex = records.findLastIndex(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const opening = records[openingIndex];

  if (opening === undefined) {
    return { shown: records, recent: [] };
  }

  const before = records.slice(0, openingIndex);
  const after = records.slice(openingIndex + 1);
  const inputs = collectEarlierInputs(before, after);

  if (opening.kind === 'renewed') {
    const compacted = before.findLast((record) => record.kind === 'compacted');

    return {
      shown: [
        ...(compacted === undefined ? [] : [compacted]),
        ...inputs,
        ...collectRebuiltTurn(before, opening.reason),
        opening,
        ...after,
      ],
      recent: [],
    };
  }

  const turnID = opening.kind === 'compacted' ? opening.turnID : null;

  const isOfTurn = (record: LoopRecord) =>
    turnID !== null && 'turnID' in record && record.turnID === turnID;

  return {
    shown: [
      ...inputs,
      ...before.filter((record) => isOfTurn(record) && isKeptInCompaction(record)),
      opening,
      ...after,
    ],
    recent: before.filter(
      (record) =>
        !isOfTurn(record) &&
        !record.erased &&
        (record.kind === 'input' || (record.kind === 'message' && hasSpoken(record))),
    ),
  };
}

// An answer after the opening shows the newest input recorded for each of its tool uses. The loop
// writes that input after the answer, so this finds one only when the log holds it out of place.
function collectEarlierInputs(
  before: readonly LoopRecord[],
  after: readonly LoopRecord[],
): LoopRecord[] {
  const recorded = new Set(
    after.flatMap((record) => (record.kind === 'tool-use-input' ? [record.toolUseID] : [])),
  );

  const missing = new Set(
    after
      .flatMap((record) => (record.kind === 'message' ? record.toolUses : []))
      .map((ref) => ref.id)
      .filter((toolUseID) => !recorded.has(toolUseID)),
  );

  return before.filter(
    (record) => record.kind === 'tool-use-input' && missing.has(record.toolUseID),
  );
}

// Whether an answer can hold words to show. One that used tools and delivered no reply said nothing.
function hasSpoken(answer: Extract<LoopRecord, { kind: 'message' }>): boolean {
  return answer.stop !== 'tool_uses' || answer.reply !== null;
}

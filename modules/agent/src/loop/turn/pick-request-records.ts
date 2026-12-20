import type { LoopRecord } from '../state/types.ts';
import { collectOpenTurnStart } from './collect-open-turn-start.ts';
import { dropOmittedTurns } from './drop-omitted-turns.ts';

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
        ...collectOpenTurnStart(before),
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
      ...before.filter(
        (record) =>
          isOfTurn(record) &&
          (record.kind === 'input' || record.kind === 'context' || record.kind === 'heads-up'),
      ),
      opening,
      ...after,
    ],
    recent: before.filter(
      (record) =>
        !isOfTurn(record) &&
        !record.erased &&
        (record.kind === 'input' || (record.kind === 'message' && record.stop !== 'calls')),
    ),
  };
}

// An answer after the opening shows the newest input recorded for each of its calls. The loop
// writes that input after the answer, so this finds one only when the log holds it out of place.
function collectEarlierInputs(
  before: readonly LoopRecord[],
  after: readonly LoopRecord[],
): LoopRecord[] {
  const recorded = new Set(
    after.flatMap((record) => (record.kind === 'call-input' ? [record.callID] : [])),
  );

  const missing = new Set(
    after
      .flatMap((record) => (record.kind === 'message' ? record.calls : []))
      .map((call) => call.id)
      .filter((callID) => !recorded.has(callID)),
  );

  return before.filter((record) => record.kind === 'call-input' && missing.has(record.callID));
}

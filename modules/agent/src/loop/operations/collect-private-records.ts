import type { LoopRecord } from '../state/types.ts';

// The records whose words a reader other than the assistant must not see: a private tool use's
// input and result, every message, tool use and request end later in that turn, which may quote it,
// and every later summary, which carries its words forward.
export function collectPrivateRecords(records: readonly LoopRecord[]): ReadonlySet<string> {
  const ends = records.filter((record) => record.kind === 'tool-use-ended' && record.isPrivate);
  const first = ends.at(0);

  if (first === undefined) {
    return new Set();
  }

  // A provider may count its tool uses from 1 again in a later turn.
  const toolUses = new Set(
    ends.flatMap((end) =>
      end.kind === 'tool-use-ended' ? [`${end.turnID}/${end.toolUseID}`] : [],
    ),
  );

  const turnStarts = new Map<string, number>();

  for (const end of ends) {
    if (end.kind === 'tool-use-ended' && !turnStarts.has(end.turnID)) {
      turnStarts.set(end.turnID, end.seq);
    }
  }

  return new Set(
    records
      .filter((record) => {
        if (record.kind === 'compacted') {
          return record.seq > first.seq;
        }

        if (
          record.kind !== 'message' &&
          record.kind !== 'tool-use-input' &&
          record.kind !== 'tool-use-ended' &&
          record.kind !== 'request-ended'
        ) {
          return false;
        }

        const isLaterInTurn = record.seq > (turnStarts.get(record.turnID) ?? Infinity);

        return (
          isLaterInTurn ||
          ((record.kind === 'tool-use-input' || record.kind === 'tool-use-ended') &&
            toolUses.has(`${record.turnID}/${record.toolUseID}`))
        );
      })
      .map((record) => record.eventID),
  );
}

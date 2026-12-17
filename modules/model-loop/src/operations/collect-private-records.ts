import type { LoopRecord } from '../state/types.ts';

// The records whose words a reader other than the assistant must not see: a private call's input
// and result, every message, call and request end later in that turn, which may quote it, and
// every later summary, which carries its words forward.
export function collectPrivateRecords(records: readonly LoopRecord[]): ReadonlySet<string> {
  const ends = records.filter((record) => record.kind === 'call-ended' && record.isPrivate);
  const first = ends.at(0);

  if (first === undefined) {
    return new Set();
  }

  const calls = new Set(ends.flatMap((end) => (end.kind === 'call-ended' ? [end.callID] : [])));
  const turnStarts = new Map<string, number>();

  for (const end of ends) {
    if (end.kind === 'call-ended' && !turnStarts.has(end.turnID)) {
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
          record.kind !== 'call-input' &&
          record.kind !== 'call-ended' &&
          record.kind !== 'request-ended'
        ) {
          return false;
        }

        const isLaterInTurn = record.seq > (turnStarts.get(record.turnID) ?? Infinity);

        return (
          isLaterInTurn ||
          ((record.kind === 'call-input' || record.kind === 'call-ended') &&
            calls.has(record.callID))
        );
      })
      .map((record) => record.eventID),
  );
}

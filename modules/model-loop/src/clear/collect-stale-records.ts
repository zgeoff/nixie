import type { Ref } from '@heynixie/core';
import type { Forget } from '../state/read-forgets.ts';
import type { LoopRecord } from '../state/types.ts';

export interface StaleRecords {
  readonly forgetSeq: number;
  readonly eventIDs: readonly string[];

  // Summaries dropped only because they held a call with no link to what it made.
  readonly untracedSummaries: number;
}

// The kinds that hold the transcript's words. A summary is kept unless it copies a forgotten
// subject or summarises a write with no link to what it made.
const CLEARED_KINDS: ReadonlySet<LoopRecord['kind']> = new Set([
  'input',
  'context',
  'message',
  'call-input',
  'call-ended',
  'renewed',
]);

// Stale after the newest forget: each transcript record written before it, each record of a request
// that started before it, and any record that copies a forgotten subject, whenever it was written.
// Null when nothing is stale.
export function collectStaleRecords(
  records: readonly LoopRecord[],
  forgets: readonly Forget[],
): StaleRecords | null {
  const newest = forgets.at(-1);

  if (newest === undefined) {
    return null;
  }

  const cut = newest.seq;

  const forgotten = new Set(forgets.map((forget) => toKey(forget.subject)));

  const earlyRequests = collectEarlyRequests(records, cut);
  const earlyCalls = collectEarlyCalls(records, cut, earlyRequests);

  const isEarly = (record: LoopRecord): boolean =>
    record.seq < cut ||
    (record.kind === 'message' && earlyRequests.has(record.requestID)) ||
    (record.kind === 'compacted' &&
      record.requestID !== null &&
      earlyRequests.has(record.requestID)) ||
    ((record.kind === 'call-input' || record.kind === 'call-ended') &&
      earlyCalls.has(record.callID));

  const stale = records.filter((record) => {
    if (record.erased) {
      return false;
    }

    if (collectRefs(record).some((ref) => forgotten.has(toKey(ref)))) {
      return true;
    }

    if (CLEARED_KINDS.has(record.kind)) {
      return isEarly(record);
    }

    return record.kind === 'compacted' && record.unlinked && isEarly(record);
  });

  if (stale.length === 0) {
    return null;
  }

  return {
    forgetSeq: cut,
    eventIDs: stale.map((record) => record.eventID),
    untracedSummaries: stale.filter(
      (record) =>
        record.kind === 'compacted' &&
        !collectRefs(record).some((ref) => forgotten.has(toKey(ref))),
    ).length,
  };
}

function toKey(ref: Ref): string {
  return `${ref.type}/${ref.id}`;
}

function collectEarlyRequests(records: readonly LoopRecord[], cut: number): ReadonlySet<string> {
  return new Set(
    records.flatMap((record) =>
      record.kind === 'request-started' && record.seq < cut ? [record.requestID] : [],
    ),
  );
}

function collectEarlyCalls(
  records: readonly LoopRecord[],
  cut: number,
  earlyRequests: ReadonlySet<string>,
): ReadonlySet<string> {
  return new Set(
    records.flatMap((record) =>
      record.kind === 'message' && (record.seq < cut || earlyRequests.has(record.requestID))
        ? record.calls.map((call) => call.id)
        : [],
    ),
  );
}

function collectRefs(record: LoopRecord): readonly Ref[] {
  if (record.kind === 'input') {
    return record.wake ? [] : [record.source];
  }

  if (record.kind === 'context' || record.kind === 'call-ended' || record.kind === 'renewed') {
    return record.sources;
  }

  if (record.kind === 'message') {
    return record.reply === null ? [] : [record.reply];
  }

  return record.kind === 'compacted' ? record.covers : [];
}

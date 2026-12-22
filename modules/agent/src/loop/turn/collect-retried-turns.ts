import type { LoopRecord } from '../state/types.ts';
import { isFailedCompaction } from './pick-step.ts';

type RequestEnd = Extract<LoopRecord, { readonly kind: 'request-ended' }>;

const REPEAT_WINDOW_MS = 60 * 60 * 1000;

// The failed requests since the last message turn opened that a retry followed, as v1 told of them.
// A failure that its first retry fixed is left out, unless another came within the hour before it.
export function collectRetriedTurns(records: readonly LoopRecord[]): readonly RequestEnd[] {
  const failures = collectFailures(records);
  const lastTurnID = findLastMessageTurnID(records);
  const openedAt = records.findIndex((record) => pickTurnID(record) === lastTurnID);
  const openedSeq = lastTurnID === null ? 0 : (records[openedAt]?.seq ?? 0);

  return failures.flatMap((failure, index) => {
    const previous = failures[index - 1];
    const next = failures[index + 1];

    const isListed =
      failure.count > 1 ||
      (next !== undefined && next.count > 1) ||
      (previous !== undefined && failure.end.atMs - previous.end.atMs <= REPEAT_WINDOW_MS);

    return failure.isRetried && isListed && failure.end.seq > openedSeq ? [failure.end] : [];
  });
}

interface Failure {
  readonly end: RequestEnd;

  // How many requests in a row had failed by then.
  readonly count: number;
  readonly isRetried: boolean;
}

function collectFailures(records: readonly LoopRecord[]): readonly Failure[] {
  const failures: Failure[] = [];
  let count = 0;

  for (const [index, record] of records.entries()) {
    if (record.kind === 'message' || record.kind === 'turn-ended') {
      count = 0;
    }

    if (
      record.kind !== 'request-ended' ||
      record.error === null ||
      record.error === 'overflow' ||
      isFailedCompaction(record)
    ) {
      continue;
    }

    count += 1;

    const isRetried = records
      .slice(index + 1)
      .some((later) => later.kind === 'request-started' && later.turnID === record.turnID);

    failures.push({ end: record, count, isRetried });
  }

  return failures;
}

function findLastMessageTurnID(records: readonly LoopRecord[]): string | null {
  const last = records.findLast((record) => record.kind === 'input' && !record.wake);

  return last === undefined ? null : pickTurnID(last);
}

function pickTurnID(record: LoopRecord): string | null {
  return 'turnID' in record ? record.turnID : null;
}

import type { LoopRecord, OpeningReason, RenewalReason } from '../state/types.ts';
import { findFreshStart } from './find-fresh-start.ts';
import { findOpened } from './find-opened.ts';

export interface OpeningFacts {
  // The name of the thread's model, or null while it has none.
  readonly model: string | null;

  // The digest of the thread's prompt and tools now, or null once the turn sent a request, since a
  // turn keeps those it began with.
  readonly digest: string | null;
}

export type Opening =
  | { readonly kind: 'open'; readonly reason: OpeningReason }
  | { readonly kind: 'renew'; readonly reason: RenewalReason };

// How the transcript opens before the next request, or null when it is open already. A changed prompt,
// tool list or model opens another one. So does a transcript that a version of nixie without openings
// began, apart from in the middle of a turn, which goes on as it began.
export function pickOpening(records: readonly LoopRecord[], facts: OpeningFacts): Opening | null {
  if (facts.model === null) {
    return null;
  }

  const opened = findOpened(records);

  if (opened !== undefined) {
    const isChanged = facts.digest !== null && opened.digest !== facts.digest;
    const isMoved = facts.digest !== null && opened.model !== facts.model;

    if (isChanged) {
      return { kind: 'renew', reason: 'definitions' };
    }

    return isMoved ? { kind: 'renew', reason: 'model' } : null;
  }

  const startIndex = records.findLastIndex(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  const isSent = records.slice(startIndex + 1).some((record) => record.kind === 'request-started');

  if (!isSent) {
    return { kind: 'open', reason: pickOpeningReason(records, records[startIndex]) };
  }

  return facts.digest === null ? null : { kind: 'renew', reason: 'definitions' };
}

function pickOpeningReason(
  records: readonly LoopRecord[],
  start: LoopRecord | undefined,
): OpeningReason {
  if (start?.kind === 'renewed') {
    return start.reason;
  }

  if (start?.kind === 'compacted') {
    return 'compaction';
  }

  return findFreshStart(records) === undefined ? 'first' : 'fresh';
}

import type { LoopRecord, OpeningReason, RenewalReason } from '../state/types.ts';
import { findFreshStart } from './find-fresh-start.ts';
import { findOpened } from './find-opened.ts';

export interface OpeningFacts {
  // The name of the thread's model, or null while it has none.
  readonly model: string | null;

  // The ID of the model's provider, or null while it has none.
  readonly provider: string | null;

  // The digest of the thread's prompt and tools now, or null once the turn opened a transcript or
  // sent a request, since a turn keeps those it began with.
  readonly digest: string | null;
}

export type Opening =
  | { readonly kind: 'open'; readonly reason: OpeningReason }
  | { readonly kind: 'renew'; readonly reason: RenewalReason };

// How the transcript opens before the next request, or null when it is open already. A changed prompt,
// tool list, model or provider opens another one, which starts with the last summary and as many of the
// recent messages as fit. A turn that moves to another model takes its own calls and results along.
export function pickOpening(records: readonly LoopRecord[], facts: OpeningFacts): Opening | null {
  if (facts.model === null) {
    return null;
  }

  const opened = findOpened(records);

  if (opened !== undefined) {
    const isChanged = facts.digest !== null && opened.digest !== facts.digest;

    // A turn keeps the model it began with, so its model only moves once it had to wait for one.
    const isMoved = opened.model !== facts.model || opened.provider !== facts.provider;

    if (isChanged) {
      return { kind: 'renew', reason: 'definitions' };
    }

    return isMoved ? { kind: 'renew', reason: 'model' } : null;
  }

  const startIndex = records.findLastIndex(
    (record) => record.kind === 'compacted' || record.kind === 'renewed',
  );

  return { kind: 'open', reason: pickOpeningReason(records, records[startIndex]) };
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

import { match } from 'ts-pattern';
import type { ActionRecord, ActivityPage } from '../../types.ts';

export interface ListedRecord {
  readonly settledSeq: number;
  readonly record: ActionRecord;
}

export type PageRequest =
  | { readonly order: 'oldest-first'; readonly afterSeq: number; readonly limit: number }
  | { readonly order: 'newest-first'; readonly beforeSeq: number | null; readonly limit: number };

// Takes one more row than the limit, so a full page knows whether another follows. An empty page
// keeps the caller's cursor. stoppedAtSeq is the last action a query read with more left; a query
// that stopped there short of the limit points its cursor at it, so the next call reads on.
export function buildActivityPage(
  rows: readonly ListedRecord[],
  request: PageRequest,
  stoppedAtSeq: number | null,
): ActivityPage {
  const page = rows.slice(0, request.limit);
  const seqs = page.map((row) => row.settledSeq);
  const newest = seqs.length === 0 ? null : Math.max(...seqs);
  const oldest = seqs.length === 0 ? null : Math.min(...seqs);
  const isStoppedEarly = stoppedAtSeq !== null && page.length < request.limit;
  const readOn = isStoppedEarly ? stoppedAtSeq : null;

  const cursors = match(request)
    .with({ order: 'oldest-first' }, (forward) => ({
      nextAfterSeq: readOn ?? newest ?? forward.afterSeq,
      nextBeforeSeq: oldest,
    }))
    .with({ order: 'newest-first' }, (backward) => ({
      nextAfterSeq: newest ?? 0,
      nextBeforeSeq: readOn ?? oldest ?? backward.beforeSeq,
    }))
    .exhaustive();

  return {
    records: page.map((row) => row.record),
    ...cursors,
    hasMore: rows.length > request.limit || stoppedAtSeq !== null,
    isStoppedEarly,
  };
}

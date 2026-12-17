import { match } from 'ts-pattern';
import type { ActionRecord, ActivityPage } from '../../types.ts';

export interface ListedRecord {
  readonly settledSeq: number;
  readonly record: ActionRecord;
}

export type PageRequest =
  | { readonly order: 'oldest-first'; readonly afterSeq: number; readonly limit: number }
  | { readonly order: 'newest-first'; readonly beforeSeq: number | null; readonly limit: number };

// Builds a page from rows already in the page's order, taking up to one more row than the limit so
// a full page knows whether another follows in that order. Each cursor keeps the caller's own when
// the page is empty, so a client keeps its place.
export function buildActivityPage(
  rows: readonly ListedRecord[],
  request: PageRequest,
): ActivityPage {
  const page = rows.slice(0, request.limit);
  const seqs = page.map((row) => row.settledSeq);
  const newest = seqs.length === 0 ? null : Math.max(...seqs);
  const oldest = seqs.length === 0 ? null : Math.min(...seqs);

  const cursors = match(request)
    .with({ order: 'oldest-first' }, (forward) => ({
      nextAfterSeq: newest ?? forward.afterSeq,
      nextBeforeSeq: oldest,
    }))
    .with({ order: 'newest-first' }, (backward) => ({
      nextAfterSeq: newest ?? 0,
      nextBeforeSeq: oldest ?? backward.beforeSeq,
    }))
    .exhaustive();

  return {
    records: page.map((row) => row.record),
    ...cursors,
    hasMore: rows.length > request.limit,
  };
}

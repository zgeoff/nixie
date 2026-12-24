import type { LoopRecord } from '../state/types.ts';

export type RequestStart = Extract<LoopRecord, { readonly kind: 'request-started' }>;

// The start of the request that a record ends, or null for a record that ends none.
export function findRequestStart(
  turn: readonly LoopRecord[],
  end: LoopRecord | undefined,
): RequestStart | null {
  if (end?.kind !== 'request-ended') {
    return null;
  }

  const start = turn.find(
    (record) => record.kind === 'request-started' && record.requestID === end.requestID,
  );

  return start?.kind === 'request-started' ? start : null;
}

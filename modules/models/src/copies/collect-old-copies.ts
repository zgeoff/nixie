import { DAY_MS } from './constants.ts';
import type { RequestCopiesOptions } from './create-request-copies.ts';

interface AgedCopy {
  readonly request_id: string;
  readonly bytes: number | null;
  readonly kept_at_ms: number | null;
}

// The copies past the days or the bytes. The newest copies that fit in the bytes stay.
export function collectOldCopies(
  copies: readonly AgedCopy[],
  limits: Pick<RequestCopiesOptions, 'days' | 'bytes'>,
  nowMs: number,
): readonly string[] {
  const newestFirst = copies.toSorted(
    (left, right) => (right.kept_at_ms ?? 0) - (left.kept_at_ms ?? 0),
  );

  const old: string[] = [];
  let total = 0;

  for (const copy of newestFirst) {
    total += copy.bytes ?? 0;

    if (total > limits.bytes || (copy.kept_at_ms ?? 0) <= nowMs - limits.days * DAY_MS) {
      old.push(copy.request_id);
    }
  }

  return old;
}

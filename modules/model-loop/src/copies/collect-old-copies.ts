import type { CopyLimits, KeptCopy } from './types.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

// The copies past either limit. The newest ones count toward the size first.
export function collectOldCopies(
  copies: readonly KeptCopy[],
  limits: CopyLimits,
  nowMs: number,
): readonly string[] {
  const newestFirst = copies.toSorted((left, right) => right.atMs - left.atMs);
  const oldestMs = nowMs - limits.days * DAY_MS;
  const removed: string[] = [];
  let bytes = 0;

  for (const copy of newestFirst) {
    bytes += copy.bytes;

    if (copy.atMs < oldestMs || bytes > limits.bytes) {
      removed.push(copy.copyID);
    }
  }

  return removed;
}

import invariant from 'tiny-invariant';
import { pickTrimmed } from './pick-trimmed.ts';
import type { Trimmed, TrimmedRule } from './pick-trimmed.ts';
import type { GrantHistoryEntry } from './types.ts';

export function pickVersionTrim(
  rule: TrimmedRule,
  earlier: readonly GrantHistoryEntry[],
  written: { readonly seq: number } | undefined,
): Trimmed {
  if (earlier.length === 0) {
    return pickTrimmed(rule, []);
  }

  invariant(written !== undefined, 'a grant version has a rule write or edit');

  return pickTrimmed(
    rule,
    earlier.filter((change) => written.seq < change.seq),
  );
}

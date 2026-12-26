import { match } from 'ts-pattern';
import type { MatchFields, RuleBody, RuledUse } from '../types.ts';

// Whether the rule would let more through for some action if the action used the second thing in place
// of the first: an allow comes to cover it, or an ask or a deny no longer catches it.
export function isLooserUse(rule: RuleBody, from: RuledUse, to: RuledUse): boolean {
  const isAllow = rule.ruling === 'allow';

  const isMatchGained = (fields: MatchFields, isCovering: boolean): boolean =>
    toRank(fields, to, isCovering) > toRank(fields, from, isCovering);

  const isMatchLost = (fields: MatchFields, isCovering: boolean): boolean =>
    toRank(fields, to, isCovering) < toRank(fields, from, isCovering);

  const blocks = rule.except ?? [];

  // A block reads the lists the other way to its rule.
  return isAllow
    ? isMatchGained(rule, true) || blocks.some((block) => isMatchLost(block, false))
    : isMatchLost(rule, false) || blocks.some((block) => isMatchGained(block, true));
}

// How far one used thing takes the fields toward a match. A list ignores a thing of a type it doesn't
// name. One of a type it names that isn't listed keeps an allow from covering the action, and does
// nothing to an ask or a deny, which any other thing can meet.
function toRank(fields: MatchFields, used: RuledUse, isCovering: boolean): number {
  return match(pickFit(fields.uses, used))
    .with('fits', () => 2)
    .with('ignored', () => 1)
    .with('stops', () => (isCovering ? 0 : 1))
    .exhaustive();
}

type Fit = 'fits' | 'ignored' | 'stops';

function pickFit(listed: MatchFields['uses'], used: RuledUse): Fit {
  const named = (listed ?? []).filter((entry) => entry.type === used.type);

  if (named.length === 0) {
    return 'ignored';
  }

  const isFit = named.some(
    (entry) => entry.in === undefined || (used.id !== null && entry.in.includes(used.id)),
  );

  return isFit ? 'fits' : 'stops';
}

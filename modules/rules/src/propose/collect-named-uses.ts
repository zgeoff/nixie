import type { RuledUse } from '../types.ts';

// The things an offered rule holds an action to, without those that come and go. When every one does,
// it keeps them all: a rule that named none would cover the action on anything.
export function collectNamedUses(
  uses: readonly RuledUse[],
  leftOutOfOfferedRules: readonly string[],
): readonly RuledUse[] {
  const named = uses.filter((used) => !leftOutOfOfferedRules.includes(used.type));

  return named.length === 0 ? uses : named;
}

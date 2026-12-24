import type { RuledUse } from '../types.ts';

// The things an offered rule holds an action to, without those that come and go.
export function collectNamedUses(
  uses: readonly RuledUse[],
  neverNamed: readonly string[],
): readonly RuledUse[] {
  return uses.filter((used) => !neverNamed.includes(used.type));
}

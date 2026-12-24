import { isCovered } from './is-covered.ts';

// The caps that a task keeps with these tools. A cap stays while its tool is away, so the tool comes back
// under it.
export function pickStandingUses(
  uses: Readonly<Record<string, number>>,
  actions: readonly string[] | null,
): Readonly<Record<string, number>> {
  return Object.fromEntries(
    Object.entries(uses).filter(([operation]) => actions === null || isCovered(actions, operation)),
  );
}

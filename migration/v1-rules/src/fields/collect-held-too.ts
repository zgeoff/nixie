import type { HeldToo } from '../v1-tools/v1-tool-holds-too.ts';
import { V1_EFFECT_HOLDS_TOO, V1_TOOL_HOLDS_TOO } from '../v1-tools/v1-tool-holds-too.ts';

// The installed operations a hold covers besides the ones its tools matched, each with the
// attention line that says why: one for each matched operation that a v1 tool's work split into,
// and one for each effect when the hold lists effects alone.
export function collectHeldToo(
  matched: readonly string[],
  effectsOnly: readonly string[] | null,
  installed: ReadonlyMap<string, unknown>,
): { readonly operations: readonly string[]; readonly attention: readonly string[] } {
  const entries = [
    ...matched.map((operation) => V1_TOOL_HOLDS_TOO.get(operation)),
    ...(effectsOnly ?? []).map((effect) => V1_EFFECT_HOLDS_TOO.get(effect)),
  ].filter((entry): entry is HeldToo => entry !== undefined);

  const held = entries
    .map((entry) => ({
      reason: entry.reason,
      operations: entry.operations.filter(
        (operation) => installed.has(operation) && !matched.includes(operation),
      ),
    }))
    .filter((entry) => entry.operations.length > 0);

  return {
    operations: [...new Set(held.flatMap((entry) => entry.operations))],
    attention: held.map(
      (entry) => `${entry.reason}, so the rule holds ${entry.operations.join(' and ')} too`,
    ),
  };
}

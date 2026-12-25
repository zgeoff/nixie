import type { V1PlaceRow, V1PlaceSource } from '../types.ts';

// Sequence 6 added p-1 at 6000 and sequence 7 added p-2 at 7000. words holds the
// opened words of a record, by its sequence, and blocked what v1's rule of blocked sites lists.
export function buildMockV1PlaceSource(
  rows: readonly V1PlaceRow[],
  blocked: readonly string[] = [],
  words: Readonly<Record<number, Readonly<Record<string, unknown>>>> = {},
): V1PlaceSource {
  return {
    rows,
    removalCount: 0,
    records: [
      { sequence: 6, atMs: 6000, placeID: 'p-1', payload: {}, fields: words[6] ?? null },
      { sequence: 7, atMs: 7000, placeID: 'p-2', payload: {}, fields: words[7] ?? null },
      { sequence: 8, atMs: 8000, placeID: 'p-1', payload: {}, fields: words[8] ?? null },
    ],
    blockRules:
      blocked.length === 0
        ? []
        : [
            {
              ruleID: 'place-blocked',
              rule: JSON.stringify({ outcome: 'deny', destinations: blocked }),
              changedAtMs: 9000,
            },
          ],
    blockRuleChanges: [],
    headAtMs: 10_000,
  };
}

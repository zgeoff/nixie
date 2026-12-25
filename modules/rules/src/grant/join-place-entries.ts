import type { PlaceEntry } from './to-place-entry.ts';

// One entry for each kind. A kind with any place needs no other of it.
export function joinPlaceEntries(entries: readonly PlaceEntry[]): PlaceEntry[] {
  return [...Map.groupBy(entries, (entry) => entry.kind)].map(([kind, group]) =>
    group.some((entry) => entry.in === undefined)
      ? { kind }
      : { kind, in: group.flatMap((entry) => entry.in ?? []) },
  );
}

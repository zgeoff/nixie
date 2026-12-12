import type { MemorySource } from '../types';

// The sources of a version with the events an edit adds, each event once, in the order cited.
export function mergeSources(
  kept: readonly MemorySource[],
  added: readonly MemorySource[],
): readonly MemorySource[] {
  const known = new Set(kept.map((source) => source.eventID));

  return [
    ...kept,
    ...added.filter((source) => {
      const isNew = !known.has(source.eventID);

      known.add(source.eventID);

      return isNew;
    }),
  ];
}

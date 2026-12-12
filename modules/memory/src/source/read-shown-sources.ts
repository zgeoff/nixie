import type { Kysely } from 'kysely';
import { readRemovedSequences } from '../record/read-removed-sequences';
import type { MemorySource, ShownMemorySource } from '../types';

// Each list of sources as a reader and the pinned core show it. A source whose event a forget began
// on stays and shows as forgotten.
export async function readShownSources(
  db: Kysely<unknown>,
  lists: readonly (readonly MemorySource[])[],
): Promise<readonly (readonly ShownMemorySource[])[]> {
  const removed = await readRemovedSequences(
    db,
    lists.flatMap((sources) => sources.map((source) => source.eventID)),
  );

  return lists.map((sources) =>
    sources.map((source) => ({ ...source, isForgotten: removed.has(source.eventID) })),
  );
}

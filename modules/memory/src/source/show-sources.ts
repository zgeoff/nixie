import type { Kysely } from 'kysely';
import { readRemovedSequences } from '../record/read-removed-sequences';
import type { ShownMemorySource } from '../types';
import { parseSources } from '../utils/parse-sources';

// The sources of each stored version column, in order. A source whose event a forget began on stays
// in the version and shows as forgotten.
export async function showSources(
  db: Kysely<unknown>,
  columns: readonly (string | null)[],
): Promise<readonly (readonly ShownMemorySource[])[]> {
  const parsed = columns.map((column) => parseSources(column));

  const removed = await readRemovedSequences(
    db,
    parsed.flatMap((sources) => sources.map((source) => source.eventID)),
  );

  return parsed.map((sources) =>
    sources.map((source) => ({ ...source, isForgotten: removed.has(source.eventID) })),
  );
}

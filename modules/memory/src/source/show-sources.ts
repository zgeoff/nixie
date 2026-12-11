import type { Kysely } from 'kysely';
import type { ShownMemorySource } from '../types';
import { parseSources } from '../utils/parse-sources';
import { readShownSources } from './read-shown-sources';

// The sources of each stored version column, in order, a forgotten one marked as forgotten.
export function showSources(
  db: Kysely<unknown>,
  columns: readonly (string | null)[],
): Promise<readonly (readonly ShownMemorySource[])[]> {
  return readShownSources(
    db,
    columns.map((column) => parseSources(column)),
  );
}

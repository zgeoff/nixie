import { SHORT_ID_BYTES, buildShortID } from '../host/build-short-id.ts';
import type { IDSource } from '../types.ts';

// An import writes short IDs itself, so it never meets the writer's check against the log. The
// returned function redraws an ID it already gave out, as the writer redraws one the log holds.
export function makeImportShortIDs(prefix: string, ids: Pick<IDSource, 'bytes'>): () => string {
  const drawn = new Set<string>();

  return () => {
    for (;;) {
      const shortID = buildShortID(prefix, ids.bytes(SHORT_ID_BYTES));

      if (!drawn.has(shortID)) {
        drawn.add(shortID);

        return shortID;
      }
    }
  };
}

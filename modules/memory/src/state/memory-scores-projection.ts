import type { Projection } from '@heynixie/kernel';
import { SURFACED_KIND } from '../constants.ts';
import type { MemoryTables } from '../types.ts';
import { parseSurfacedClear } from './parse-surfaced-clear.ts';
import { toOwnTables } from './to-own-tables.ts';

// How well each fact matched by words, each time a thread was shown it. One that no search by words
// brought has no score.
export const memoryScoresProjection: Projection<MemoryTables> = {
  name: 'scores',
  version: 1,
  kinds: [SURFACED_KIND],
  reset: async (db) => {
    await toOwnTables(db).deleteFrom('memory_scores').execute();
  },
  apply: async (db, event) => {
    const surfaced = parseSurfacedClear(event.clear);

    if (surfaced.threadID === null) {
      return;
    }

    await toOwnTables(db)
      .insertInto('memory_scores')
      .values({
        seq: event.seq,
        thread_id: surfaced.threadID,
        item_id: event.subject.id,
        words_version: surfaced.version,
        at_ms: event.atMs,
        score: surfaced.score,
      })
      .execute();
  },
  forget: async (db, envelope) => {
    await toOwnTables(db)
      .deleteFrom('memory_scores')
      .where('item_id', '=', envelope.subject.id)
      .execute();
  },
};

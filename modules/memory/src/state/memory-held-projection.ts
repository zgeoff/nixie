import type { Projection } from '@heynixie/kernel';
import { EDITED_KIND, SURFACED_KIND, WRITTEN_KIND } from '../constants.ts';
import type { MemoryTables } from '../types.ts';
import { parseMemoryClear } from './parse-memory-clear.ts';
import { parseSurfacedClear } from './parse-surfaced-clear.ts';
import { toOwnTables } from './to-own-tables.ts';

// The newest words of each fact that a thread's own tools showed it. What a turn's context brought is
// left out, because the thread's shown items already say so.
export const memoryHeldProjection: Projection<MemoryTables> = {
  name: 'held',
  version: 1,
  kinds: [SURFACED_KIND, WRITTEN_KIND, EDITED_KIND],
  reset: async (db) => {
    await toOwnTables(db).deleteFrom('memory_held').execute();
  },
  apply: async (db, event) => {
    const held = pickHeld(event.kind, event.clear);

    if (held === null) {
      return;
    }

    await toOwnTables(db)
      .insertInto('memory_held')
      .values({
        thread_id: held.threadID,
        item_id: event.subject.id,
        words_version: held.wordsVersion,
        seq: event.seq,
      })
      .onConflict((conflict) =>
        conflict
          .columns(['thread_id', 'item_id'])
          .doUpdateSet({ words_version: held.wordsVersion, seq: event.seq }),
      )
      .execute();
  },
  forget: async (db, envelope) => {
    await toOwnTables(db)
      .deleteFrom('memory_held')
      .where('item_id', '=', envelope.subject.id)
      .execute();
  },
};

interface Held {
  readonly threadID: string;
  readonly wordsVersion: number;
}

function pickHeld(eventKind: string, clear: unknown): Held | null {
  if (eventKind === SURFACED_KIND) {
    const surfaced = parseSurfacedClear(clear);
    const isFromTool = surfaced.reason === 'search' || surfaced.reason === 'named';

    return surfaced.threadID === null || !isFromTool
      ? null
      : { threadID: surfaced.threadID, wordsVersion: surfaced.version };
  }

  const version = parseMemoryClear(eventKind, clear);
  const threadID = version.maker?.threadID ?? null;

  // A thread that only filed a fact elsewhere read no words of it.
  return version.kind !== 'version' || threadID === null || version.wordsVersion !== version.version
    ? null
    : { threadID, wordsVersion: version.wordsVersion };
}

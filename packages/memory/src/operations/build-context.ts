import { operation } from '@heynixie/core';
import type { Operation } from '@heynixie/core';
import { DEFAULT_TRIGGER_SETTINGS } from '../constants.ts';
import { parseContextInput } from '../inputs/parse-context-input.ts';
import type { MemorySearch } from '../search/create-memory-search.ts';
import { parseItemRow } from '../state/parse-item-row.ts';
import type { ContextInput, ContextOutput, ContextQuery } from '../types.ts';
import { readItem } from './read-item.ts';
import { readRecalledItem } from './read-recalled-item.ts';

// What memory brings into a turn: every pinned item, and the few unpinned items that match the
// turn's text closely, above floors set higher than an asked-for recall's, so a loose match stays
// out of a turn that never asked for memory.
export function buildContext(
  search: MemorySearch,
): Operation<ContextInput, ContextOutput, ContextQuery> {
  return operation<ContextInput, ContextOutput, ContextQuery>({
    parse: parseContextInput,

    prepare: (input) => encodeContextQuery(search, input.text),

    run(tx, input, query) {
      const pinned = tx
        .all(
          `SELECT * FROM memory_items WHERE state = 'active' AND is_pinned = 1
            AND (until_ms IS NULL OR until_ms > ?) ORDER BY created_at_ms, item_id`,
          tx.nowMs,
        )
        .flatMap((row) => {
          const item = readRecalledItem(tx, parseItemRow(row), { includeHistory: false });

          return item === undefined ? [] : [item];
        });

      const found = search.readMatches(tx, {
        query: input.text,
        vector: query.vector,
        limit: DEFAULT_TRIGGER_SETTINGS.items,
        minScore: DEFAULT_TRIGGER_SETTINGS.minScore,
        minSimilarity: DEFAULT_TRIGGER_SETTINGS.minSimilarity,
        excludedKeys: pinned.map((item) => item.itemID),
      });

      const triggered = found.matches.flatMap((match) => {
        const row = readItem(tx, match.key);
        const { key: _key, ...scores } = match;

        const item =
          row === undefined
            ? undefined
            : readRecalledItem(tx, row, { includeHistory: false, search: scores });

        return item === undefined ? [] : [item];
      });

      if (query.isEncoderFailed) {
        return { pinned, triggered, searchMode: 'keyword', fallback: 'encoder-failed' };
      }

      return {
        pinned,
        triggered,
        searchMode: found.mode,
        ...(found.fallback === undefined ? {} : { fallback: found.fallback }),
      };
    },
  });
}

// A turn still gets its pinned items and keyword matches when the encoder fails, and the output
// says so, as v1's did.
async function encodeContextQuery(search: MemorySearch, text: string): Promise<ContextQuery> {
  try {
    return { vector: await search.encodeQuery(text), isEncoderFailed: false };
  } catch {
    return { vector: null, isEncoderFailed: true };
  }
}

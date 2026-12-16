import type { WriteTx } from '@heynixie/core';
import { readItemContent } from '../operations/read-item-content.ts';
import type { MemoryOptions, QueryVector, SearchFallback, SearchMode } from '../types.ts';
import { buildVectorQuery } from './build-vector-query.ts';
import { collectMergedRankings } from './collect-merged-rankings.ts';
import type { RankedMatch } from './collect-merged-rankings.ts';
import { createVectorIndex, toStoredVector } from './create-vector-index.ts';
import { splitContentWords } from './split-content-words.ts';

export interface SearchRequest {
  readonly query: string;
  readonly vector: QueryVector;
  readonly limit: number;
  readonly minScore?: number;
  readonly minSimilarity: number;
  readonly excludedKeys?: readonly string[];
}

export interface SearchResult {
  readonly matches: readonly RankedMatch[];
  readonly mode: SearchMode;
  readonly fallback?: SearchFallback;
}

export interface PendingText {
  readonly itemID: string;
  readonly contentEventID: string;
  readonly text: string;
}

// The search state of one running host: the keyword index and the item vectors, both in process
// memory only. Each read first brings them in line with the committed active items, so a rolled
// back write never leaves an entry, and a forgotten item's words and vectors are dropped.
export interface MemorySearch {
  readonly readMatches: (tx: WriteTx, request: SearchRequest) => SearchResult;
  readonly readPendingTexts: (tx: WriteTx, limit: number) => readonly PendingText[];
  readonly setVectors: (
    itemID: string,
    contentEventID: string,
    vectors: readonly Int8Array[],
  ) => void;
  readonly remove: (itemID: string) => void;
  readonly encodeQuery: (text: string) => Promise<QueryVector>;
  readonly encodeDocument: (text: string) => Promise<readonly Int8Array[]>;
}

export function createMemorySearch(options: MemoryOptions): MemorySearch {
  const keywordIndex = options.keywordIndex;
  const vectorIndex = createVectorIndex();
  const excludedWords = options.excludedWords ?? [];

  // the content event each indexed item was indexed from
  const indexed = new Map<string, string>();
  const vectored = new Map<string, string>();

  const remove = (itemID: string) => {
    keywordIndex.remove(itemID);
    vectorIndex.remove(itemID);
    indexed.delete(itemID);
    vectored.delete(itemID);
  };

  const sync = (tx: WriteTx) => {
    const live = readLiveItems(tx);

    for (const itemID of indexed.keys()) {
      if (live.get(itemID) !== indexed.get(itemID)) {
        remove(itemID);
      }
    }

    for (const [itemID, contentEventID] of live) {
      if (indexed.has(itemID)) {
        continue;
      }

      const content = readItemContent(tx, contentEventID);

      if (content !== null) {
        const words = [content.text, content.gist, content.topic, ...content.triggers].join(' ');

        keywordIndex.set(itemID, splitContentWords(words));
        indexed.set(itemID, contentEventID);
      }
    }
  };

  return {
    readMatches: (tx, request) => {
      sync(tx);

      const keywordMatches = keywordIndex.readMatches(splitContentWords(request.query), {
        limit: request.limit,
        minScore: request.minScore ?? 0,
        excludedKeys: request.excludedKeys ?? [],
        excludedWords,
      });

      const vectorMatches =
        request.vector === null
          ? []
          : vectorIndex.readMatches(request.vector, {
              limit: request.limit,
              minSimilarity: request.minSimilarity,
              excludedKeys: request.excludedKeys ?? [],
            });

      const matches = collectMergedRankings(keywordMatches, vectorMatches).slice(0, request.limit);

      if (options.encoder === undefined) {
        return { matches, mode: 'keyword' };
      }

      const isRebuilding = [...indexed].some(
        ([itemID, eventID]) => vectored.get(itemID) !== eventID,
      );

      return isRebuilding
        ? { matches, mode: 'hybrid', fallback: 'rebuilding' }
        : { matches, mode: 'hybrid' };
    },

    readPendingTexts: (tx, limit) => {
      sync(tx);

      return [...indexed]
        .filter(([itemID, eventID]) => vectored.get(itemID) !== eventID)
        .slice(0, limit)
        .flatMap(([itemID, contentEventID]) => {
          const content = readItemContent(tx, contentEventID);

          return content === null ? [] : [{ itemID, contentEventID, text: content.text }];
        });
    },

    // An item that changed while its vectors were made keeps none, so the next pass encodes it again.
    setVectors: (itemID, contentEventID, vectors) => {
      if (indexed.get(itemID) === contentEventID) {
        vectorIndex.set(itemID, vectors);
        vectored.set(itemID, contentEventID);
      }
    },

    remove,

    encodeQuery: async (text) => {
      const query = buildVectorQuery(text, excludedWords);

      if (options.encoder === undefined || query === '') {
        return null;
      }

      const [vector] = await options.encoder.encode([query], 'query');

      return vector === undefined ? null : toStoredVector(vector);
    },

    encodeDocument: async (text) => {
      if (options.encoder === undefined) {
        return [];
      }

      const chunks = options.encoder.splitText?.(text) ?? [text];

      const vectors = await options.encoder.encode(chunks, 'document');

      return vectors.map((vector) => toStoredVector(vector));
    },
  };
}

// Active items whose end time has not passed, by item ID, with their content event.
function readLiveItems(tx: WriteTx): ReadonlyMap<string, string> {
  const rows = tx.all(
    `SELECT item_id, content_event_id FROM memory_items
      WHERE state = 'active' AND content_event_id IS NOT NULL AND (until_ms IS NULL OR until_ms > ?)`,
    tx.nowMs,
  );

  return new Map(
    rows.flatMap((row) =>
      typeof row['item_id'] === 'string' && typeof row['content_event_id'] === 'string'
        ? [[row['item_id'], row['content_event_id']] as const]
        : [],
    ),
  );
}

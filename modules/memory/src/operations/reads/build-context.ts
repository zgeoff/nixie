import { done } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import type { QueryVector } from '@heynixie/search';
import { z } from 'zod';
import {
  DEFAULT_TRIGGER_SETTINGS,
  MEMORY_ITEM_TYPE,
  PINNED_FLAG,
  READS_MEMORY,
} from '../../constants.ts';
import { toContextMark } from '../../context/to-context-mark.ts';
import { contextInput } from '../../inputs/context-input.ts';
import type { ContextInput } from '../../inputs/context-input.ts';
import { readMemoryItems } from '../../items/read-memory-items.ts';
import type { MemoryScope, RecalledItem } from '../../types.ts';
import {
  recalledItemOutput,
  searchFallbackOutput,
  searchModeOutput,
} from '../recalled-item-output.ts';
import type { MemoryParts } from '../types.ts';
import { readHitItems } from './read-hit-items.ts';
import { readRecalledItem } from './read-recalled-item.ts';
import { readVisibleItems } from './read-visible-items.ts';

export const contextOutput = z.object({
  pinned: z.array(recalledItemOutput),
  triggered: z.array(recalledItemOutput),
  searchMode: searchModeOutput,
  fallback: searchFallbackOutput.optional(),
});

type ContextOutput = z.infer<typeof contextOutput>;

// Its match floors sit above recall's, so a loose match stays out of a turn that never asked for
// memory. An item whose version the next request still carries is left out, so a pin comes once
// per window and again only when it changes.
export function buildContext(
  parts: MemoryParts,
): Operation<MemoryScope, ContextInput, ContextOutput, never, QueryVector> {
  return {
    description:
      "Reads the memory a turn brings in: the pinned items and the few items that match the turn's text, leaving out each item the thread already holds at its current version.",
    input: contextInput,
    output: contextOutput,
    content: ['text'],

    // The text is a copy of the turn's messages. The record of this action names none of them, so a
    // forget of one couldn't erase it there.
    secret: { input: ['text'] },
    impact: () => READS_MEMORY,
    describe: () => ({
      sentence: 'Read the memory for a turn',
      fields: [],
      approvingChangesNothing: true,
    }),
    sources: (output) =>
      [...output.pinned, ...output.triggered].map((item) => ({
        type: MEMORY_ITEM_TYPE,
        id: item.itemID,
      })),
    prepare: (input) => parts.phrases.encodeQuery(input.text),
    apply: async (tx, input, vector) => {
      const given = new Set(input.given);

      const pinned = await readPinnedItems(tx, parts);

      const pinnedIDs = new Set<string>(pinned.map((item) => item.itemID));

      const visible = await readVisibleItems(tx, { nowMs: tx.nowMs });

      // Only an item's phrases bring it into a turn, each phrase alone.
      const found = parts.phrases.readHits({
        text: input.text,
        query: vector,
        limit: DEFAULT_TRIGGER_SETTINGS.items,
        minScore: DEFAULT_TRIGGER_SETTINGS.minScore,
        minSimilarity: DEFAULT_TRIGGER_SETTINGS.minSimilarity,
        isVisible: (subject) => {
          const item = visible.get(subject.id);

          return (
            item !== undefined &&
            !pinnedIDs.has(item.itemID) &&
            !given.has(toContextMark(item.itemID, item.version))
          );
        },
      });

      const triggered = await readHitItems(tx, parts, found.hits, false);

      return done({
        pinned: pinned.filter((item) => !given.has(toContextMark(item.itemID, item.version))),
        triggered,
        searchMode: found.mode,
        ...(found.fallback === undefined ? {} : { fallback: found.fallback }),
      });
    },
  };
}

// Every active pinned item before its end time, oldest first.
async function readPinnedItems(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
): Promise<readonly RecalledItem[]> {
  const heads = await parts.items.list(tx, { flag: PINNED_FLAG });

  const items: RecalledItem[] = [];

  const lookups = await readMemoryItems(
    tx,
    parts.items,
    heads.map((head) => head.item.id),
  );

  for (const lookup of lookups) {
    if (
      lookup.kind === 'found' &&
      (lookup.item.body.untilMs === null || lookup.item.body.untilMs > tx.nowMs)
    ) {
      const item = await readRecalledItem(tx, parts.items, lookup, { includeHistory: false });

      items.push(item);
    }
  }

  return items.toSorted(
    (left, right) =>
      left.createdAtMs - right.createdAtMs || left.itemID.localeCompare(right.itemID),
  );
}

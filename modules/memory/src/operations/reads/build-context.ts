import { done, field } from '@heynixie/kernel';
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
import type { ContextInput, ToldPin } from '../../inputs/context-input.ts';
import { countTokens } from '../../items/count-tokens.ts';
import { readMemoryItems } from '../../items/read-memory-items.ts';
import { toItemID } from '../../items/to-item-id.ts';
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

const pinName = z.object({ itemID: field.id('memory.item'), shortID: z.string() });
const unreadPin = pinName.extend({ version: z.int() });

// isEnded tells a pin past its end time from one that was unpinned or retired.
const lostPin = pinName.extend({ isEnded: z.boolean() });

export const contextOutput = z.object({
  pinned: z.array(recalledItemOutput),

  // The told items that are pinned no more, apart from a forgotten one, which nothing names again.
  unpinned: z.array(lostPin),

  // The pinned items whose words would not open.
  unread: z.array(unreadPin),
  core: z.object({ items: z.int(), tokens: z.int(), budgetTokens: z.int() }),
  triggered: z.array(recalledItemOutput),
  searchMode: searchModeOutput,
  fallback: searchFallbackOutput.optional(),
});

export type ContextOutput = z.infer<typeof contextOutput>;

// Its match floors sit above recall's, so a loose match stays out of a turn that never asked for
// memory. A pinned item told at its version is left out, so a pin comes once per window and again only
// when it changes, or when its words stop or start to open. So is a match whose version the next request still carries.
export function buildContext(
  parts: MemoryParts,
): Operation<MemoryScope, ContextInput, ContextOutput, never, QueryVector> {
  return {
    description:
      "Reads the memory a turn brings in: the pinned items, what changed among them since the thread was told, and the few items that match the turn's text, leaving out each item the thread already holds at its current version.",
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
      const told = new Map((input.told ?? []).map((pin) => [pin.itemID, pin]));

      const pins = await readPinnedItems(tx, parts);

      const pinned = pins.pinned;
      const unread = pins.unread;

      const pinnedIDs = new Set<string>([...pinned, ...unread].map((item) => item.itemID));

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

      const unpinnedIDs = [...told.keys()].filter((itemID) => !pinnedIDs.has(itemID));

      return done({
        pinned: pinned.filter((item) => !isTold(told.get(item.itemID), item.version, false)),
        unpinned: await readUnpinnedNames(tx, parts, new Set(unpinnedIDs), pins.endedIDs),
        unread: unread.filter((item) => !isTold(told.get(item.itemID), item.version, true)),
        core: {
          items: pinnedIDs.size,
          tokens: pinned.reduce((total, item) => total + countTokens(item.text), 0),
          budgetTokens: parts.pinnedCoreTokens,
        },
        triggered,
        searchMode: found.mode,
        ...(found.fallback === undefined ? {} : { fallback: found.fallback }),
      });
    },
  };
}

interface PinnedItems {
  // Every active pinned item before its end time, oldest first.
  readonly pinned: readonly RecalledItem[];

  // Those that would not open. They are still pinned, so nothing may say that they aren't.
  readonly unread: ContextOutput['unread'];

  // Those past their end time, which no turn brings in.
  readonly endedIDs: ReadonlySet<string>;
}

async function readPinnedItems(tx: ReadTx<MemoryScope>, parts: MemoryParts): Promise<PinnedItems> {
  const heads = await parts.items.list(tx, { flag: PINNED_FLAG });

  const items: RecalledItem[] = [];
  const unread: ContextOutput['unread'] = [];

  const endedIDs = new Set<string>();

  const lookups = await readMemoryItems(
    tx,
    parts.items,
    heads.map((head) => head.item.id),
  );

  for (const [index, head] of heads.entries()) {
    const lookup = lookups[index];

    if (
      lookup?.kind === 'found' &&
      lookup.item.body.untilMs !== null &&
      lookup.item.body.untilMs <= tx.nowMs
    ) {
      endedIDs.add(head.item.id);
      continue;
    }

    if (lookup?.kind === 'found') {
      const item = await readRecalledItem(tx, parts.items, lookup, { includeHistory: false });

      items.push(item);
    }

    if (lookup?.kind === 'damaged') {
      unread.push({
        itemID: toItemID(head.item.id),
        shortID: head.shortID,
        version: head.version,
      });
    }
  }

  const pinned = items.toSorted(
    (left, right) =>
      left.createdAtMs - right.createdAtMs || left.itemID.localeCompare(right.itemID),
  );

  return { pinned, unread, endedIDs };
}

// Whether the thread was told of the version as it reads now: with its words, or that they won't open.
function isTold(pin: ToldPin | undefined, version: number, isUnread: boolean): boolean {
  return pin?.version === version && (pin.isUnread === true) === isUnread;
}

async function readUnpinnedNames(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  itemIDs: ReadonlySet<string>,
  endedIDs: ReadonlySet<string>,
): Promise<ContextOutput['unpinned']> {
  if (itemIDs.size === 0) {
    return [];
  }

  const heads = await parts.items.list(tx, { state: 'any' });

  return heads
    .filter((head) => itemIDs.has(head.item.id))
    .map((head) => ({
      itemID: toItemID(head.item.id),
      shortID: head.shortID,
      isEnded: endedIDs.has(head.item.id),
    }));
}

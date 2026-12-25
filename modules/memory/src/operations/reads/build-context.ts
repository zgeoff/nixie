import { done } from '@heynixie/kernel';
import type { ActionOrigin, ApplyTx, NoIntent, Operation, ReadTx } from '@heynixie/kernel';
import type { QueryVector } from '@heynixie/search';
import { z } from 'zod';
import {
  MAX_RELATED_ITEMS,
  MEMORY_ITEM_TYPE,
  READS_MEMORY,
  SURFACED_KIND,
} from '../../constants.ts';
import { toShownMemory } from '../../context/to-shown-memory.ts';
import { contextInput } from '../../inputs/context-input.ts';
import type { ContextInput, ToldPin } from '../../inputs/context-input.ts';
import { countTokens } from '../../items/count-tokens.ts';
import { readLabelRows } from '../../items/read-label-rows.ts';
import { newsOutput } from '../../news/news-output.ts';
import { readNewsSeq } from '../../news/read-news-seq.ts';
import { readNews } from '../../news/read-news.ts';
import type { MemoryNews } from '../../news/read-news.ts';
import { buildIndex } from '../../topics/build-index.ts';
import type { MemoryIndex } from '../../topics/build-index.ts';
import { indexLeftOutOutput } from '../../topics/index-left-out-output.ts';
import { indexTopicOutput } from '../../topics/index-topic-output.ts';
import type { MemoryScope } from '../../types.ts';
import { writeSurfaced } from '../../usage/write-surfaced.ts';
import {
  recalledItemOutput,
  searchFallbackOutput,
  searchModeOutput,
} from '../recalled-item-output.ts';
import type { MemoryParts } from '../types.ts';
import { readHeld } from './read-held.ts';
import { readHitItems } from './read-hit-items.ts';
import { readOwnPinIDs } from './read-own-pin-ids.ts';
import { lostPin, readLostPins, readPinnedItems, unreadPin } from './read-pinned-items.ts';
import { readVisibleItems } from './read-visible-items.ts';

export const contextOutput = z.object({
  pinned: z.array(recalledItemOutput),

  // The told items that are pinned no more, apart from a forgotten one, which the news names. The
  // items that the thread pinned and that ended before its next turn join them.
  unpinned: z.array(lostPin),

  // The pinned items whose words would not open.
  unread: z.array(unreadPin),
  core: z.object({ items: z.int(), tokens: z.int(), budgetTokens: z.int() }),

  // The topics of every other item, as a transcript opens.
  index: z.array(indexTopicOutput),
  indexLeftOut: indexLeftOutOutput,
  news: z.array(newsOutput),
  newsLeftOut: z.int(),

  // What the next turn passes as toldSeq.
  seq: z.int(),
  triggered: z.array(recalledItemOutput),
  related: z.array(recalledItemOutput),

  // What each element of an item carries, the same through a transcript, so a block built again keeps
  // its bytes.
  key: z.string(),
  searchMode: searchModeOutput,
  fallback: searchFallbackOutput.optional(),
});

export type ContextOutput = z.infer<typeof contextOutput>;

const KEY_LENGTH = 12;

interface ContextVectors {
  readonly text: QueryVector;
  readonly related: QueryVector | null;
}

// Its match floors sit above recall's, so a loose match stays out of a turn that never asked for
// memory. A pinned item told at its words is left out, so a pin comes once per window and again only
// when its words change, or when they stop or start to open. So is a match whose words the thread holds.
export function buildContext(
  parts: MemoryParts,
): Operation<MemoryScope, ContextInput, ContextOutput, never, ContextVectors> {
  return {
    description:
      "Reads the memory a turn brings in: the pinned items, what changed since the thread was told, the index as a transcript opens, and the few items that match the turn's text or bear on what a step changed, leaving out each item the thread already holds.",
    input: contextInput,
    output: contextOutput,
    content: ['text', 'relatedTo'],
    recordsUse: [SURFACED_KIND],

    // Both are copies of words that belong to messages and actions. The record of this action names
    // none of them, so a forget of one couldn't erase it there.
    secret: { input: ['text', 'relatedTo'] },
    impact: () => READS_MEMORY,
    describe: () => ({ sentence: 'Read the memory for a turn', fields: [] }),
    prepare: async (input) => ({
      text: await parts.phrases.encodeQuery(input.text),
      related:
        input.relatedTo === undefined ? null : await parts.search.encodeQuery(input.relatedTo),
    }),
    apply: async (tx, input, vectors) => {
      const toldPins = input.told ?? [];

      const told = new Map(toldPins.map((pin) => [pin.itemID, pin]));

      const heldPins = toldPins.filter((pin) => pin.version > 0);
      const gonePins = toldPins.filter((pin) => pin.version === 0);

      const pins = await readPinnedItems(tx, parts, tx.action);

      const pinnedIDs = new Set<string>(
        [...pins.pinned, ...pins.unread].map((item) => item.itemID),
      );

      const ownPinIDs =
        input.toldSeq === undefined
          ? []
          : await readOwnPinIDs(tx, { threadID: input.threadID, toldSeq: input.toldSeq });

      const ownPins = await readLostPins(
        tx,
        ownPinIDs.filter((itemID) => !told.has(itemID)),
      );

      const lostPins = [
        ...(await readLostPins(
          tx,
          heldPins.map((pin) => pin.itemID).filter((itemID) => !pinnedIDs.has(itemID)),
        )),

        // The thread pinned these since it was last told, and they ended before it could be.
        ...ownPins.filter((pin) => pin.isEnded),
      ];

      const gone = await readLostPins(
        tx,
        gonePins.map((pin) => pin.itemID),
      );

      // The pinned memory's own block tells of these, or told of them before.
      const toldPinIDs = new Set([
        ...pinnedIDs,
        ...[...lostPins, ...gone].filter((pin) => pin.isEnded).map((pin) => pin.itemID),
      ]);

      const index = input.opens
        ? await readIndex(tx, parts)
        : { topics: [], leftOut: { topics: 0, items: 0 } };

      const news: MemoryNews =
        input.toldSeq === undefined
          ? { items: [], leftOut: 0 }
          : await readNews(tx, parts, {
              threadID: input.threadID,
              toldSeq: input.toldSeq,
              pinnedIDs: toldPinIDs,
            });

      // The thread reads these elsewhere in the same context.
      const shownIDs = new Set([
        ...pinnedIDs,
        ...news.items.flatMap((item) => (item.text === null ? [] : [item.itemID])),
      ]);

      const matched = await readMatchedItems(tx, parts, { input, vectors, shownIDs });

      return done({
        pinned: pins.pinned.filter(
          (item) => !isTold(told.get(item.itemID), item.wordsVersion, false),
        ),
        unpinned: lostPins,
        unread: pins.unread.filter((item) => !isTold(told.get(item.itemID), item.version, true)),
        core: {
          items: pinnedIDs.size,
          tokens: pins.pinned.reduce((total, item) => total + countTokens(item.text), 0),
          budgetTokens: parts.pinnedCoreTokens,
        },
        index: [...index.topics],
        indexLeftOut: { ...index.leftOut },
        news: [...news.items],
        newsLeftOut: news.leftOut,
        seq: await readNewsSeq(tx),
        ...matched,
        key: tx.fingerprint(`elements:${input.threadID}:${input.epoch}`).slice(0, KEY_LENGTH),
      });
    },
  };
}

async function readIndex(tx: ReadTx<MemoryScope>, parts: MemoryParts): Promise<MemoryIndex> {
  if (parts.index.tokens === 0) {
    return { topics: [], leftOut: { topics: 0, items: 0 } };
  }

  const rows = await readLabelRows(tx, parts.labels);

  const index = buildIndex(
    rows.filter((row) => row.state === 'active' && !row.isPinned),
    {
      tokens: parts.index.tokens,
      openTopicItems: parts.index.openTopicItems,
      ownerName: parts.ownerName,
    },
  );

  // Opens the items whose words it shows, so a forget of one finds each copy of the index.
  await parts.items.readMany(
    tx,
    index.topics.flatMap((topic) =>
      topic.gists.map((held) => ({ type: MEMORY_ITEM_TYPE, id: held.itemID })),
    ),
  );

  return index;
}

type MatchedItems = Pick<ContextOutput, 'triggered' | 'related' | 'searchMode' | 'fallback'>;

interface Turn {
  readonly input: ContextInput;
  readonly vectors: ContextVectors;
  readonly shownIDs: ReadonlySet<string>;
}

// The items whose phrases the text mentions, and those that bear on what a step changed.
async function readMatchedItems(
  tx: ApplyTx<MemoryScope, NoIntent>,
  parts: MemoryParts,
  turn: Turn,
): Promise<MatchedItems> {
  const input = turn.input;
  const vectors = turn.vectors;
  const shownIDs = turn.shownIDs;

  const given = new Set(input.given);

  const held = await readHeldVersions(tx, parts, input, tx.action);
  const visible = await readVisibleItems(tx, { nowMs: tx.nowMs });

  const isNew = (itemID: string): boolean => {
    const item = visible.get(itemID);

    return (
      item !== undefined &&
      !shownIDs.has(itemID) &&
      held.get(itemID) !== item.wordsVersion &&
      !given.has(toShownMemory(itemID, item.wordsVersion))
    );
  };

  const floors = {
    minScore: parts.triggers.minScore,
    minSimilarity: parts.triggers.minSimilarity,
  };

  const shape = { action: tx.action, includeHistory: false, describesSources: false };

  const found = parts.phrases.readHits({
    text: input.text,
    query: vectors.text,
    limit: parts.triggers.items,
    ...floors,
    isVisible: (subject) => isNew(subject.id),
  });

  const triggered = await readHitItems(tx, parts, found.hits, shape);

  const triggeredIDs = new Set<string>(triggered.map((item) => item.itemID));

  const relatedHits =
    vectors.related === null
      ? []
      : parts.search.readHits({
          text: input.relatedTo ?? '',
          query: vectors.related,
          limit: MAX_RELATED_ITEMS,
          ...floors,
          isVisible: (subject) => isNew(subject.id) && !triggeredIDs.has(subject.id),
        }).hits;

  const related = await readHitItems(tx, parts, relatedHits, shape);

  await writeSurfaced(tx, parts, {
    items: triggered,
    reason: 'trigger',
    threadID: input.threadID,
  });

  await writeSurfaced(tx, parts, { items: related, reason: 'related', threadID: input.threadID });

  return {
    triggered,
    related,
    searchMode: found.mode,
    ...(found.fallback === undefined ? {} : { fallback: found.fallback }),
  };
}

// A transcript that opens carries no earlier result, so the thread holds nothing yet.
async function readHeldVersions(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  input: ContextInput,
  action: ActionOrigin,
): Promise<ReadonlyMap<string, number>> {
  if (input.opens) {
    return new Map();
  }

  const transcript = await parts.readTranscript(tx.wired, action);

  return readHeld(tx, { threadID: input.threadID, afterSeq: transcript?.openedSeq ?? 0 });
}

// Whether the thread was told of the words as they read now: with the words, or that they won't open.
function isTold(pin: ToldPin | undefined, version: number, isUnread: boolean): boolean {
  return pin?.version === version && (pin.isUnread === true) === isUnread;
}

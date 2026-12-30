import { done } from '@heynixie/kernel';
import type { ActionOrigin, ApplyTx, NoIntent, Operation, ReadTx } from '@heynixie/kernel';
import type { QueryVector } from '@heynixie/search';
import { requireReach } from '@heynixie/versions';
import type { Reach } from '@heynixie/versions';
import { z } from 'zod';
import { MAX_RELATED_ITEMS, READS_MEMORY, SURFACED_KIND } from '../../constants.ts';
import { toShownMemory } from '../../context/to-shown-memory.ts';
import { contextInput } from '../../inputs/context-input.ts';
import type { ContextInput } from '../../inputs/context-input.ts';
import { readHeldMemory } from '../../items/read-held-memory.ts';
import { newsOutput } from '../../news/news-output.ts';
import { readNewsSeq } from '../../news/read-news-seq.ts';
import { readNews } from '../../news/read-news.ts';
import { indexLeftOutOutput } from '../../topics/index-left-out-output.ts';
import { indexTopicOutput } from '../../topics/index-topic-output.ts';
import { readIndex } from '../../topics/read-index.ts';
import type { MemoryScope } from '../../types.ts';
import { writeSurfaced } from '../../usage/write-surfaced.ts';
import {
  recalledItemOutput,
  searchFallbackOutput,
  searchModeOutput,
} from '../recalled-item-output.ts';
import type { MemoryParts } from '../types.ts';
import { addLinkCounts } from './add-link-counts.ts';
import { readHeld } from './read-held.ts';
import { readHitItems } from './read-hit-items.ts';
import { readVisibleItems } from './read-visible-items.ts';

export const contextOutput = z.object({
  // The topics of every item, as a transcript opens.
  index: z.array(indexTopicOutput),
  indexLeftOut: indexLeftOutOutput,
  news: z.array(newsOutput),

  // What the next turn passes as toldSeq.
  seq: z.int(),
  triggered: z.array(recalledItemOutput),
  related: z.array(recalledItemOutput),
  searchMode: searchModeOutput,
  fallback: searchFallbackOutput.optional(),
});

export type ContextOutput = z.infer<typeof contextOutput>;

interface ContextVectors {
  readonly text: QueryVector;
  readonly related: QueryVector | null;
}

// Its match floors sit above recall's, so a loose match stays out of a turn that never asked for
// memory. A match whose words the thread holds is left out.
export function buildContext(
  parts: MemoryParts,
): Operation<MemoryScope, ContextInput, ContextOutput, never, ContextVectors> {
  return {
    description:
      "Reads the memory a turn brings in: what changed since the thread was told, the index as a transcript opens, and the few items that match the turn's text or bear on what a step changed, leaving out each item the thread already holds.",
    input: contextInput,
    output: contextOutput,
    content: ['text', 'relatedTo'],
    recordsUse: [SURFACED_KIND],

    // Keep the turn's text out of the activity record.
    secret: { input: ['text', 'relatedTo'] },
    impact: () => READS_MEMORY,
    describe: () => ({ sentence: 'Read the memory for a turn', fields: [] }),
    prepare: async (input) => ({
      text: await parts.phrases.encodeQuery(input.text),
      related:
        input.relatedTo === undefined ? null : await parts.search.encodeQuery(input.relatedTo),
    }),
    apply: async (tx, input, vectors) => {
      const reach = await requireReach(tx.wired, parts.agents, tx.action.actor);

      const index = input.opens
        ? await readIndex(tx, parts, reach)
        : { topics: [], leftOut: { topics: 0, items: 0 } };

      const news =
        input.toldSeq === undefined
          ? []
          : await readNews(tx, parts, { threadID: input.threadID, toldSeq: input.toldSeq, reach });

      // The thread reads these elsewhere in the same context.
      const shownIDs = new Set<string>(
        news.flatMap((item) => (item.text === null ? [] : [item.itemID])),
      );

      const matched = await readMatchedItems(tx, parts, { input, vectors, shownIDs, reach });

      return done({
        index: [...index.topics],
        indexLeftOut: { ...index.leftOut },
        news: [...news],
        seq: await readNewsSeq(tx),
        ...matched,
      });
    },
  };
}

type MatchedItems = Pick<ContextOutput, 'triggered' | 'related' | 'searchMode' | 'fallback'>;

interface Turn {
  readonly input: ContextInput;
  readonly vectors: ContextVectors;
  readonly shownIDs: ReadonlySet<string>;
  readonly reach: Reach;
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
  const reachable = await readHeldMemory(tx, parts, { reach: turn.reach });

  const isNew = (itemID: string): boolean => {
    const wordsVersion = visible.get(itemID);

    return (
      reachable.has(itemID) &&
      wordsVersion !== undefined &&
      !shownIDs.has(itemID) &&
      held.get(itemID) !== wordsVersion &&
      !given.has(toShownMemory(itemID, wordsVersion))
    );
  };

  const floors = {
    minScore: parts.triggers.minScore,
    minSimilarity: parts.triggers.minSimilarity,
  };

  const shape = {
    action: tx.action,
    includeHistory: false,
    describesSources: false,
    reach: turn.reach,
  };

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
    triggered: await addLinkCounts(tx, parts, tx.action, triggered),
    related: await addLinkCounts(tx, parts, tx.action, related),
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

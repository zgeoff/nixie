import { formatMessageTime, makeFenceSource } from '@heynixie/agent';
import type { Changed, ContextBlock, ContextSource } from '@heynixie/agent';
import { MAX_GIVEN_ITEMS, SHOWN_MEMORY_NAMESPACE } from '../constants.ts';
import { contextOutput } from '../operations/reads/build-context.ts';
import type { ContextOutput } from '../operations/reads/build-context.ts';
import { collectContextBlocks, collectRelatedBlocks } from './collect-context-blocks.ts';
import { formatItemCount } from './format-item-count.ts';
import { makeDayFormatter } from './make-day-formatter.ts';
import { pickToldPins } from './pick-told-pins.ts';
import { pickToldSeq } from './pick-told-seq.ts';

export interface MemoryContextOptions {
  // Whether the thread gets memory at all, which the distribution decides for each thread.
  readonly includesThread: (threadID: string) => boolean;

  // Whether the status lines of the thread's transcripts say how much is pinned.
  readonly includesStatus: (threadID: string) => boolean;

  // Whether the thread hears what changed in memory outside it.
  readonly includesNews: (threadID: string) => boolean;

  // The operations whose changes are worth a look for related items.
  readonly relatedAfter: readonly string[];

  // The thread that the user talks in.
  readonly conversationThreadID: string;
  readonly nowMs: () => number;

  // The user's configured name.
  readonly ownerName: string;

  // A fresh random ID, for the tags around each fact's words.
  readonly newID: () => string;
}

// The model loop's context reader. It runs memory.context through the query's act, so grants and
// policy apply. A call that did not run throws with its result's kind, so the loop records the
// failure instead of a turn that silently lost its memory, and no pin reads as unpinned.
export function makeMemoryContext(options: MemoryContextOptions): ContextSource {
  const newFence = makeFenceSource(options.newID);

  return async (query) => {
    const nowMs = options.nowMs();
    const relatedTo = pickRelatedText(query.changed, options.relatedAfter);

    // The pins already came with the turn's messages, so a step's changes bring related items alone.
    const isForChangeAlone =
      query.text === '' && query.changed.length > 0 && query.opening === null;

    if ((isForChangeAlone && relatedTo === null) || !options.includesThread(query.threadID)) {
      return [];
    }

    const opens = query.opening !== null;
    const told = opens ? null : pickToldPins(query.givenItems);
    const includesNews = options.includesNews(query.threadID);

    const toldSeq =
      includesNews && !opens && !isForChangeAlone ? pickToldSeq(query.givenItems) : null;

    const result = await query.act('memory.context', {
      threadID: query.threadID,
      opens,
      text: query.text,
      given: collectGivenItems(query.givenItems),
      told: told ?? [],
      ...(toldSeq === null ? {} : { toldSeq }),
      ...(relatedTo === null ? {} : { relatedTo }),
    });

    if (result.kind !== 'done') {
      throw new Error(
        `memory context ended ${result.kind}, so your pinned memory could not be read`,
      );
    }

    const output = contextOutput.parse(result.value);

    const view = {
      told,
      includesNews,
      threadID: query.threadID,
      conversationThreadID: options.conversationThreadID,
      formatDay: makeDayFormatter(query.zone, nowMs),
      formatTime: (atMs: number) => formatMessageTime(atMs, query.zone, nowMs),
      newFence,
      ownerName: options.ownerName,
    };

    if (isForChangeAlone) {
      return collectRelatedBlocks(output, view);
    }

    const blocks = collectContextBlocks(output, view);

    return opens && options.includesStatus(query.threadID)
      ? [...buildStatus(output.core), ...blocks]
      : blocks;
  };
}

// What the changes worth a look said, or null when there is none.
function pickRelatedText(
  changed: readonly Changed[],
  relatedAfter: readonly string[],
): string | null {
  const texts = changed
    .filter((change) => relatedAfter.includes(change.operation) && change.text.trim() !== '')
    .map((change) => change.text);

  return texts.length === 0 ? null : texts.join('\n');
}

// Memory's own shown items, once each. Past the cap only the newest stay, so a long thread resends its
// oldest items instead of losing memory for every turn until the next compaction.
function collectGivenItems(givenItems: readonly string[]): string[] {
  const own = givenItems.filter((shownItem) => shownItem.startsWith(`${SHOWN_MEMORY_NAMESPACE}:`));

  return [...new Set(own)].slice(-MAX_GIVEN_ITEMS);
}

function buildStatus(core: ContextOutput['core']): readonly ContextBlock[] {
  return [
    `Pinned memory: ${formatItemCount(core.items)}`,
    `Pinned memory tokens: ${core.tokens} of ${core.budgetTokens}`,
  ].map((text) => ({ title: 'Status', text, sources: [], isStatus: true }));
}

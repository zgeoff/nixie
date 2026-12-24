import type { ContextBlock, ContextSource } from '@heynixie/agent';
import { MAX_GIVEN_ITEMS, SHOWN_MEMORY_NAMESPACE } from '../constants.ts';
import { contextOutput } from '../operations/reads/build-context.ts';
import type { ContextOutput } from '../operations/reads/build-context.ts';
import { collectContextBlocks } from './collect-context-blocks.ts';
import { formatItemCount } from './format-item-count.ts';
import { makeDayFormatter } from './make-day-formatter.ts';
import { pickToldPins } from './pick-told-pins.ts';

export interface MemoryContextOptions {
  // Whether the thread gets memory at all, which the distribution decides for each thread.
  readonly includesThread: (threadID: string) => boolean;

  // Whether the status lines of the thread's transcripts say how much is pinned.
  readonly includesStatus: (threadID: string) => boolean;
  readonly nowMs: () => number;

  // The user's configured name.
  readonly ownerName: string;
}

// The model loop's per-turn context reader. It runs memory.context through the query's act, so
// grants and policy apply. A call that did not run throws with its result's kind, so the loop
// records the failure instead of a turn that silently lost its memory, and no pin reads as unpinned.
export function makeMemoryContext(options: MemoryContextOptions): ContextSource {
  return async (query) => {
    // Memory recalls nothing for a change yet, and its pins already came with the turn's messages.
    const isForChangeAlone = query.text === '' && query.changed.length > 0;

    if (isForChangeAlone || !options.includesThread(query.threadID)) {
      return [];
    }

    const told = pickToldPins(query.givenItems);

    const result = await query.act('memory.context', {
      threadID: query.threadID,
      text: query.text,
      given: collectGivenItems(query.givenItems),
      told: told ?? [],
    });

    if (result.kind !== 'done') {
      throw new Error(
        `memory context ended ${result.kind}, so your pinned memory could not be read`,
      );
    }

    const output = contextOutput.parse(result.value);

    const blocks = collectContextBlocks(output, {
      told,
      formatDay: makeDayFormatter(query.zone, options.nowMs()),
      ownerName: options.ownerName,
    });

    return query.opening !== null && options.includesStatus(query.threadID)
      ? [...buildStatus(output.core), ...blocks]
      : blocks;
  };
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

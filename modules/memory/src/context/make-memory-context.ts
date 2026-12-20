import type { ContextSource } from '@heynixie/agent';
import { CONTEXT_MARK_NAMESPACE, MAX_GIVEN_MARKS } from '../constants.ts';
import type { ContextInput } from '../inputs/context-input.ts';
import { contextOutput } from '../operations/reads/build-context.ts';
import { collectContextBlocks } from './collect-context-blocks.ts';

export interface MemoryContextOptions {
  // Whether the thread gets memory at all, which the distribution decides for each thread.
  readonly includesThread: (threadID: string) => boolean;
}

// The model loop's per-turn context reader. It runs memory.context through the query's act, so
// grants and policy apply. A call that did not run throws with its result's kind, so the loop
// records the failure instead of a turn that silently lost its memory.
export function makeMemoryContext(options: MemoryContextOptions): ContextSource {
  return async (query) => {
    if (!options.includesThread(query.threadID)) {
      return [];
    }

    const input: ContextInput = {
      threadID: query.threadID,
      text: query.text,
      given: collectGivenMarks(query.givenMarks),
    };

    const result = await query.act('memory.context', input);

    if (result.kind !== 'done') {
      throw new Error(`memory context ended ${result.kind}`);
    }

    return collectContextBlocks(contextOutput.parse(result.value));
  };
}

// Memory's own marks, once each. Past the cap only the newest stay, so a long thread resends its
// oldest items instead of losing memory for every turn until the next compaction.
function collectGivenMarks(givenMarks: readonly string[]): string[] {
  const own = givenMarks.filter((mark) => mark.startsWith(`${CONTEXT_MARK_NAMESPACE}:`));

  return [...new Set(own)].slice(-MAX_GIVEN_MARKS);
}

import type { ContextBlock, ContextQuery } from '@heynixie/agent';
import { CONTEXT_MARK_NAMESPACE, MAX_GIVEN_MARKS } from '../constants.ts';
import type { ContextInput } from '../inputs/context-input.ts';
import { contextOutput } from '../operations/reads/context-output.ts';
import { collectContextBlocks } from './collect-context-blocks.ts';

// The memory each turn starts with, as a context source of the model loop. An action that did not
// run throws with its result's kind, so the loop records the failure instead of a turn that
// silently lost its memory.
export async function readMemoryContext(
  query: Pick<ContextQuery, 'threadID' | 'text' | 'givenMarks' | 'act'>,
): Promise<readonly ContextBlock[]> {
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
}

// Memory's own marks, once each. Past the cap only the newest stay, so a long thread resends its
// oldest items instead of losing memory for every turn until the next compaction.
function collectGivenMarks(givenMarks: readonly string[]): string[] {
  const own = givenMarks.filter((mark) => mark.startsWith(`${CONTEXT_MARK_NAMESPACE}:`));

  return [...new Set(own)].slice(-MAX_GIVEN_MARKS);
}

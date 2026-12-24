import type { ActionResult, Listing } from '@heynixie/kernel';
import { createWordingFaults } from '../../surfaces/create-wording-faults.ts';
import { createToolWords } from '../../surfaces/list/create-tool-words.ts';
import { resolveToolOutcome } from '../../surfaces/results/resolve-tool-outcome.ts';
import type { WordingOptions, WordsHost } from '../../surfaces/types.ts';
import type { ToolOutcome } from '../../types.ts';

export interface WordedResult {
  readonly listing: Listing;
  readonly result: ActionResult;
  readonly threadID: string;
  readonly zone: string;
}

// A result as the model reads it outside the tool use that it came from.
export function wordResult(
  host: WordsHost,
  options: WordingOptions,
  worded: WordedResult,
): Promise<ToolOutcome> {
  return resolveToolOutcome(
    {
      host,
      options,
      faults: createWordingFaults(host.log),
      tools: createToolWords(host, options),
    },
    { ...worded, key: 'late', read: host.read },
  );
}

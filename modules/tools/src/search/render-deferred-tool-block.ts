import { toSDKToolName } from '../tool-name/to-sdk-tool-name';
import { toolSearchName } from './constants';

// The block at the end of a transcript's first message that lists each deferred tool by the name
// the model reads, or null when the opening defers none. A cache spike measured this wording: the
// model searched first in each of 4 plan requests, and in 1 of 3 on one OpenAI model.
export function renderDeferredToolBlock(names: readonly string[]): string | null {
  if (names.length === 0) {
    return null;
  }

  return [
    `Deferred tools. You cannot call one of these until ${toSDKToolName(toolSearchName)} loads it:`,
    ...names.map((name) => `- ${name}`),
  ].join('\n');
}

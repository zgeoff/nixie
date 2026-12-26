import type { Schema } from '@cfworker/json-schema';
import { isRecord } from '@zgeoff/std';
import { ENTRY_KEYWORDS } from './constants.ts';

// Wraps the parts under which cfworker goes on past an entry that breaks one. It would keep every error
// of each such entry until the list ends, which takes gigabytes, and with the wrap it keeps two. The
// form takes the same values. The parts already have their addresses, and a wrap needs none.
export function wrapEntryParts(nodes: readonly Schema[]): void {
  for (const node of nodes) {
    const held = ENTRY_KEYWORDS.filter((keyword) => node[keyword] !== undefined);

    Object.assign(
      node,
      Object.fromEntries(held.map((keyword) => [keyword, toWrapped(node[keyword])])),
    );

    if (node.patternProperties !== undefined) {
      node.patternProperties = Object.fromEntries(
        Object.entries(node.patternProperties).map(([pattern, part]) => [pattern, toWrapped(part)]),
      );
    }
  }
}

// cfworker drops every error inside a "not".
function toWrapped(part: unknown): Schema | boolean {
  return isRecord(part) ? { not: { not: part } } : part === true;
}

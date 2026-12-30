import { ACTION_SOURCE_TYPE } from '../constants.ts';
import type { ShownSource } from '../types.ts';

const MAX_NAMED_KINDS = 3;

// What an item came from, such as "a message and a web_fetch result", by the kinds of its first 3
// sources, or null for an item with no source.
export function formatSourceKinds(
  sources: readonly Pick<ShownSource, 'source' | 'hiddenType' | 'words'>[],
): string | null {
  const kinds = [...new Set(sources.slice(0, MAX_NAMED_KINDS).map((shown) => formatKind(shown)))];
  const last = kinds.pop();

  if (last === undefined) {
    return null;
  }

  return kinds.length === 0 ? last : `${kinds.join(', ')} and ${last}`;
}

// Every type is named <feature>.<record>, and the record's name is the word for it. The words of an
// action name the tool that ran it.
function formatKind(shown: Pick<ShownSource, 'source' | 'hiddenType' | 'words'>): string {
  const type = shown.source?.type ?? shown.hiddenType ?? '';

  if (type === ACTION_SOURCE_TYPE) {
    return shown.words ?? 'a tool result';
  }

  const record = type.slice(type.indexOf('.') + 1).replaceAll('-', ' ');

  return `${/^[aeiou]/u.test(record) ? 'an' : 'a'} ${record}`;
}

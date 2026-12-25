const MAX_NAMED_KINDS = 3;

// What an item came from, such as "a message and a tool's result", by the kinds of its first 3
// sources, or null for an item with no source.
export function formatSourceKinds(types: readonly string[]): string | null {
  const kinds = [...new Set(types.slice(0, MAX_NAMED_KINDS).map((type) => formatKind(type)))];
  const last = kinds.pop();

  if (last === undefined) {
    return null;
  }

  return kinds.length === 0 ? last : `${kinds.join(', ')} and ${last}`;
}

const ACTION_TYPE = 'kernel.action';

// Every type is named <feature>.<record>, and the record's name is the word for it.
function formatKind(type: string): string {
  if (type === ACTION_TYPE) {
    return "a tool's result";
  }

  const record = type.slice(type.indexOf('.') + 1).replaceAll('-', ' ');

  return `${/^[aeiou]/u.test(record) ? 'an' : 'a'} ${record}`;
}

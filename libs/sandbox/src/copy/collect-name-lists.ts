import { toBytes } from './to-bytes.ts';

// the most bytes of names that one exec takes on its standard input
const NAME_LIST_BYTES = 512 * 1024;

// Joins the items into standard inputs of a bounded size, and never splits one.
export function collectNameLists(items: readonly string[]): readonly Uint8Array[] {
  const lists: string[] = [];
  let current = '';

  for (const item of items) {
    if (current !== '' && current.length + item.length > NAME_LIST_BYTES) {
      lists.push(current);

      current = '';
    }

    current += item;
  }

  if (current !== '') {
    lists.push(current);
  }

  return lists.map((list) => toBytes(list));
}

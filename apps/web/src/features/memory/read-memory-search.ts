import type { MemorySearch } from './memory-page.tsx';

// The memory page's search from the address bar: the words and the item the owner opened.
export function readMemorySearch(search: Record<string, unknown>): MemorySearch {
  const query = readText(search['query']);
  const item = readText(search['item']);

  return { ...(query === undefined ? {} : { query }), ...(item === undefined ? {} : { item }) };
}

function readText(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

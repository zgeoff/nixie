import type { NotebookSearch } from './types.ts';

// The notebook's search from the address bar, keeping only the words, tag and retired flag.
export function readNotebookSearch(search: Record<string, unknown>): NotebookSearch {
  const query = readText(search['query']);
  const tag = readText(search['tag']);

  return {
    ...(query === undefined ? {} : { query }),
    ...(tag === undefined ? {} : { tag }),
    ...(search['retired'] === true ? { retired: true } : {}),
  };
}

function readText(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

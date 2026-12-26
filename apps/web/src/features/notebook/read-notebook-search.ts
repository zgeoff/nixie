import type { NoteSearch, NotebookSearch } from './types.ts';

// The search of the list from the address bar.
export function readNotebookSearch(search: Record<string, unknown>): NotebookSearch {
  const query = readText(search['query']);
  const tags = readText(search['tags']);

  return {
    ...(query === undefined ? {} : { query }),
    ...(tags === undefined ? {} : { tags }),
    ...(search['retired'] === true ? { retired: true } : {}),
    ...readPrivateSearch(search),
  };
}

// The version and the switch of one note's page from the address bar.
export function readNoteSearch(search: Record<string, unknown>): NoteSearch {
  const version = search['version'];

  return {
    ...(typeof version === 'number' && Number.isSafeInteger(version) && version > 0
      ? { version }
      : {}),
    ...readPrivateSearch(search),
  };
}

export function readPrivateSearch(search: Record<string, unknown>): { readonly private?: true } {
  return search['private'] === true ? { private: true } : {};
}

function readText(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

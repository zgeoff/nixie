import type { NoteSearch, NotebookSearch } from './types.ts';

// The search of the list from the address bar.
export function readNotebookSearch(search: Record<string, unknown>): NotebookSearch {
  const query = readText(search['query']);
  const tags = readText(search['tags']);
  const whose = readText(search['whose']);

  return {
    ...(query === undefined ? {} : { query }),
    ...(tags === undefined ? {} : { tags }),
    ...(search['retired'] === true ? { retired: true } : {}),
    ...(search['self'] === true ? { self: true } : {}),
    ...(whose === undefined ? {} : { whose }),
  };
}

// The version of one note from the address bar.
export function readNoteSearch(search: Record<string, unknown>): NoteSearch {
  const version = search['version'];
  const filters = readNotebookSearch(search);

  return typeof version === 'number' && Number.isSafeInteger(version) && version > 0
    ? { ...filters, version }
    : filters;
}

function readText(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

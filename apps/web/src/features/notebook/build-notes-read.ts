import type { InputOf } from '@heynixie/contract';
import type { NotebookSearch } from './types.ts';

export type NotesRead =
  | { readonly operation: 'notebook.list'; readonly input: InputOf<'notebook.list'> }
  | { readonly operation: 'notebook.find'; readonly input: InputOf<'notebook.find'> };

// notebook.find refuses a search with neither text nor a tag, so the whole notebook reads through
// notebook.list.
export function buildNotesRead(search: NotebookSearch, limit: number): NotesRead {
  const include = search.retired === true ? 'all' : 'current';

  if (search.query === undefined && search.tag === undefined) {
    return { operation: 'notebook.list', input: { include, limit } };
  }

  return {
    operation: 'notebook.find',
    input: {
      ...(search.query === undefined ? {} : { text: search.query }),
      ...(search.tag === undefined ? {} : { tag: search.tag }),
      include,
      limit,
    },
  };
}

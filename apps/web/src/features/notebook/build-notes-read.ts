import type { InputOf } from '@heynixie/contract';
import { toWhoseInput } from '../../system/owners/to-whose-input.ts';
import { parseNoteTags } from './parse-note-tags.ts';
import type { NotebookSearch } from './types.ts';

export type NotesRead =
  | { readonly operation: 'notebook.list'; readonly input: InputOf<'notebook.list'> }
  | { readonly operation: 'notebook.find'; readonly input: InputOf<'notebook.find'> };

// Words rank the notes, best first. With none, the notes read by their last edit.
export function buildNotesRead(search: NotebookSearch): NotesRead {
  const tags = parseNoteTags(search.tags ?? '');

  const shared = {
    include: search.retired === true ? 'all' : 'current',
    ...(tags.length === 0 ? {} : { tags }),
    ...toWhoseInput(search.whose),
  } as const;

  return search.query === undefined
    ? {
        operation: 'notebook.list',
        input: { ...shared, ...(search.self === true ? { isPrivate: true } : {}) },
      }
    : { operation: 'notebook.find', input: { query: search.query, ...shared } };
}

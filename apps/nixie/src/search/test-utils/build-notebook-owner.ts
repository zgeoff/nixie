import type { JsonObject } from '@heynixie/kernel';
import type { SearchOwner } from '@heynixie/search';
import type { NotebookName } from './build-search-notebook.ts';

// What a notebook declares to search: each note's text, by words and by meaning.
export function buildNotebookOwner(name: NotebookName): SearchOwner {
  return {
    owner: name,
    declarations: [{ kind: `${name}.note-written`, keywords: readNoteText, vectors: readNoteText }],
  };
}

function readNoteText(payload: JsonObject): string | null {
  const text = payload['text'];

  return typeof text === 'string' ? text : null;
}

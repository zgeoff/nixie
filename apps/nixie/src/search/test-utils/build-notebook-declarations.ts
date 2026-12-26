import type { JsonObject } from '@heynixie/kernel';
import type { SearchDeclaration } from '@heynixie/search';
import type { NotebookName } from './build-search-notebook.ts';

// What a notebook makes searchable: each note's text, by words and by meaning.
export function buildNotebookDeclarations(name: NotebookName): readonly SearchDeclaration[] {
  return [{ kind: `${name}.note-written`, keywords: readNoteText, vectors: readNoteText }];
}

function readNoteText(payload: JsonObject): string | null {
  const text = payload['text'];

  return typeof text === 'string' ? text : null;
}
